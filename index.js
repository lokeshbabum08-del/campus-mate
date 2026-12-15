"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.sendUpcomingClassReminders = exports.onAssignmentCreated = exports.onAnnouncementCreated = exports.updateStudentAttendance = exports.adminDeleteAccount = exports.adminCreateAccount = exports.adminSetUserRole = exports.studentLoginWithUsnAndName = void 0;
const admin = require("firebase-admin");
const https_1 = require("firebase-functions/v2/https");
const firestore_1 = require("firebase-functions/v2/firestore");
const scheduler_1 = require("firebase-functions/v2/scheduler");
const firebase_functions_1 = require("firebase-functions");
admin.initializeApp();
const db = admin.firestore();
/**
 * Helper: verify caller is an authenticated admin using custom claims or Firestore users doc.
 */
async function assertAdmin(uid, tokenRole) {
    if (!uid) {
        throw new https_1.HttpsError("unauthenticated", "Authentication is required.");
    }
    if (tokenRole === "admin") {
        return uid;
    }
    const userSnap = await db.collection("users").doc(uid).get();
    if (!userSnap.exists || userSnap.data()?.role !== "admin") {
        throw new https_1.HttpsError("permission-denied", "Admin privileges are required for this action.");
    }
    return uid;
}
/**
 * Helper: verify caller is faculty or admin.
 */
async function assertFacultyOrAdmin(uid, tokenRole) {
    if (!uid) {
        throw new https_1.HttpsError("unauthenticated", "Authentication is required.");
    }
    if (tokenRole === "admin" || tokenRole === "faculty") {
        return tokenRole;
    }
    const userSnap = await db.collection("users").doc(uid).get();
    const role = userSnap.data()?.role;
    if (role !== "admin" && role !== "faculty") {
        throw new https_1.HttpsError("permission-denied", "Faculty or Admin privileges are required.");
    }
    return role;
}
/**
 * 1. Student Login with ONLY Student USN No & Student Name.
 * Looks up the verified student record in Firestore and mints a Firebase Custom Token
 * so the client signs in with real Firebase Auth (`signInWithCustomToken`).
 */
exports.studentLoginWithUsnAndName = (0, https_1.onCall)(async (request) => {
    const rawUsn = typeof request.data?.usn === "string" ? request.data.usn.trim().toUpperCase() : "";
    const rawName = typeof request.data?.studentName === "string" ? request.data.studentName.trim() : "";
    if (!rawUsn || !rawName) {
        throw new https_1.HttpsError("invalid-argument", "Both Student USN No and Student Name are required.");
    }
    const usnWithoutSuffix = rawUsn.replace(/-T$/, "");
    const possibleUsns = [...new Set([rawUsn, usnWithoutSuffix, `${usnWithoutSuffix}-T`])];
    try {
        const studentsSnap = await db
            .collection("students")
            .where("usn", "in", possibleUsns)
            .limit(5)
            .get();
        if (studentsSnap.empty) {
            throw new https_1.HttpsError("not-found", "No enrolled student found with that USN.");
        }
        const normalizedInputName = rawName.replace(/\s+/g, " ").toLowerCase();
        const matchedDoc = studentsSnap.docs.find((studentDoc) => {
            const storedName = String(studentDoc.data().fullName || "")
                .trim()
                .replace(/\s+/g, " ")
                .toLowerCase();
            return storedName === normalizedInputName;
        });
        if (!matchedDoc) {
            throw new https_1.HttpsError("permission-denied", "Student Name does not match the registered USN record.");
        }
        const studentData = matchedDoc.data();
        if (studentData.status === "suspended" || studentData.status === "inactive") {
            throw new https_1.HttpsError("permission-denied", "This student account is currently inactive.");
        }
        const uid = String(studentData.uid || matchedDoc.id);
        const storedUsn = String(studentData.usn || rawUsn).toUpperCase();
        const customToken = await admin.auth().createCustomToken(uid, {
            role: "student",
            usn: storedUsn,
        });
        return {
            token: customToken,
            uid,
            usn: storedUsn,
        };
    }
    catch (error) {
        if (error instanceof https_1.HttpsError) {
            throw error;
        }
        const message = error instanceof Error ? error.message : String(error);
        if (message.includes("RESOURCE_EXHAUSTED") ||
            message.toLowerCase().includes("quota exceeded")) {
            throw new https_1.HttpsError("resource-exhausted", "Firebase quota or billing limit reached. Check Firebase Console usage and billing, wait for the daily quota reset, or upgrade the plan.");
        }
        firebase_functions_1.logger.error("Student login failed unexpectedly.", error);
        throw new https_1.HttpsError("internal", "Student login could not finish. Check the Cloud Function logs and Firebase Admin configuration.");
    }
});
/**
 * 2. Admin: Assign or update user roles (student | faculty | admin) server-side.
 */
exports.adminSetUserRole = (0, https_1.onCall)(async (request) => {
    await assertAdmin(request.auth?.uid, request.auth?.token?.campusRole ?? request.auth?.token?.role);
    const targetUid = typeof request.data?.uid === "string" ? request.data.uid.trim() : "";
    const newRole = request.data?.role;
    if (!targetUid || !["student", "faculty", "admin"].includes(newRole)) {
        throw new https_1.HttpsError("invalid-argument", "Valid target uid and role (student, faculty, admin) are required.");
    }
    const targetUser = await admin.auth().getUser(targetUid);
    const { campusRole: _legacyRole, ...targetClaims } = targetUser.customClaims || {};
    await admin.auth().setCustomUserClaims(targetUid, {
        ...targetClaims,
        role: newRole,
    });
    await db.collection("users").doc(targetUid).set({
        role: newRole,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    }, { merge: true });
    return { success: true, uid: targetUid, role: newRole };
});
/**
 * 3. Admin: Provision a new Student or Faculty Auth + Firestore account.
 */
exports.adminCreateAccount = (0, https_1.onCall)(async (request) => {
    await assertAdmin(request.auth?.uid, request.auth?.token?.campusRole ?? request.auth?.token?.role);
    const email = typeof request.data?.email === "string" ? request.data.email.trim().toLowerCase() : "";
    const password = typeof request.data?.password === "string" ? request.data.password : "";
    const fullName = typeof request.data?.fullName === "string" ? request.data.fullName.trim() : "";
    const role = request.data?.role;
    const usn = typeof request.data?.usn === "string" ? request.data.usn.trim().toUpperCase() : "";
    const department = typeof request.data?.department === "string" ? request.data.department.trim() : "";
    const semester = typeof request.data?.semester === "string" ? request.data.semester.trim() : "";
    const section = typeof request.data?.section === "string" ? request.data.section.trim() : "A";
    if (!email || password.length < 6 || !fullName || !["student", "faculty", "admin"].includes(role)) {
        throw new https_1.HttpsError("invalid-argument", "Valid email, password (min 6 chars), fullName, and role are required.");
    }
    if (role === "student" && !usn) {
        throw new https_1.HttpsError("invalid-argument", "Student USN is required for student accounts.");
    }
    const userRecord = await admin.auth().createUser({
        email,
        password,
        displayName: fullName,
    });
    await admin.auth().setCustomUserClaims(userRecord.uid, {
        role,
        ...(usn ? { usn } : {}),
    });
    const batch = db.batch();
    const now = admin.firestore.FieldValue.serverTimestamp();
    batch.set(db.collection("users").doc(userRecord.uid), {
        uid: userRecord.uid,
        email,
        displayName: fullName,
        role,
        usn: usn || null,
        department: department || null,
        semester: semester || null,
        createdAt: now,
        updatedAt: now,
    });
    if (role === "student") {
        batch.set(db.collection("students").doc(userRecord.uid), {
            uid: userRecord.uid,
            usn,
            fullName,
            email,
            department,
            semester,
            section,
            status: "active",
            createdAt: now,
            updatedAt: now,
        });
    }
    else if (role === "faculty") {
        batch.set(db.collection("faculty").doc(userRecord.uid), {
            uid: userRecord.uid,
            employeeId: usn || `FAC-${userRecord.uid.slice(0, 6).toUpperCase()}`,
            fullName,
            email,
            department,
            designation: "Faculty",
            createdAt: now,
            updatedAt: now,
        });
    }
    await batch.commit();
    return { success: true, uid: userRecord.uid };
});
/**
 * 4. Admin: Delete a user account cleanly from Firebase Auth and Firestore.
 */
exports.adminDeleteAccount = (0, https_1.onCall)(async (request) => {
    const adminUid = await assertAdmin(request.auth?.uid, request.auth?.token?.campusRole ?? request.auth?.token?.role);
    const targetUid = typeof request.data?.uid === "string" ? request.data.uid.trim() : "";
    if (!targetUid || targetUid === adminUid) {
        throw new https_1.HttpsError("invalid-argument", "Cannot delete empty or currently active admin UID.");
    }
    await admin.auth().deleteUser(targetUid).catch(() => null);
    await Promise.all([
        db.collection("users").doc(targetUid).delete().catch(() => null),
        db.collection("students").doc(targetUid).delete().catch(() => null),
        db.collection("faculty").doc(targetUid).delete().catch(() => null),
    ]);
    return { success: true, uid: targetUid };
});
/**
 * 5. Faculty/Admin: Update official student subject attendance transactionally.
 * Prevents any client tampering and calculates exact percentage server-side.
 */
exports.updateStudentAttendance = (0, https_1.onCall)(async (request) => {
    await assertFacultyOrAdmin(request.auth?.uid, request.auth?.token?.campusRole ?? request.auth?.token?.role);
    const studentUid = String(request.data?.studentUid || "").trim();
    const subjectId = String(request.data?.subjectId || "").trim();
    const attendedClasses = Number(request.data?.attendedClasses);
    const totalClasses = Number(request.data?.totalClasses);
    if (!studentUid ||
        !subjectId ||
        !Number.isInteger(attendedClasses) ||
        !Number.isInteger(totalClasses) ||
        attendedClasses < 0 ||
        totalClasses < attendedClasses) {
        throw new https_1.HttpsError("invalid-argument", "Invalid student, subject, or attendance counts.");
    }
    const [studentSnap, subjectSnap] = await Promise.all([
        db.collection("students").doc(studentUid).get(),
        db.collection("subjects").doc(subjectId).get(),
    ]);
    if (!studentSnap.exists || !subjectSnap.exists) {
        throw new https_1.HttpsError("not-found", "Student or subject record not found.");
    }
    const student = studentSnap.data();
    const subject = subjectSnap.data();
    const percentage = totalClasses === 0 ? 100 : Math.round((attendedClasses / totalClasses) * 1000) / 10;
    const docId = `${studentUid}_${subjectId}`;
    await db.collection("attendance").doc(docId).set({
        studentUid,
        studentUsn: student.usn,
        studentName: student.fullName,
        subjectId,
        subjectCode: subject.code,
        subjectName: subject.name,
        department: subject.department || student.department || "",
        semester: subject.semester || student.semester || "",
        attendedClasses,
        totalClasses,
        percentage,
        lastUpdatedBy: request.auth?.uid,
        updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    }, { merge: true });
    return { success: true, docId, percentage };
});
/**
 * Helper: Deliver FCM push notifications and persist notification records.
 */
async function broadcastToMatchingUsers(params) {
    let query = db.collection("users").where("role", "==", "student");
    if (params.department) {
        query = query.where("department", "==", params.department);
    }
    if (params.semester) {
        query = query.where("semester", "==", params.semester);
    }
    const usersSnap = await query.get();
    if (usersSnap.empty)
        return;
    const tokens = [];
    const batch = db.batch();
    const now = admin.firestore.FieldValue.serverTimestamp();
    usersSnap.docs.forEach((doc) => {
        const data = doc.data();
        const notifRef = db.collection("notifications").doc();
        batch.set(notifRef, {
            recipientUid: doc.id,
            title: params.title,
            body: params.body,
            type: params.type,
            link: params.link,
            read: false,
            createdAt: now,
        });
        if (Array.isArray(data.fcmTokens)) {
            data.fcmTokens.forEach((t) => {
                if (typeof t === "string" && t.length > 0)
                    tokens.push(t);
            });
        }
    });
    await batch.commit();
    if (tokens.length > 0) {
        await admin.messaging().sendEachForMulticast({
            tokens: tokens.slice(0, 500),
            notification: {
                title: params.title,
                body: params.body,
            },
            data: {
                link: params.link,
                type: params.type,
            },
        });
    }
}
/**
 * 6. Firestore Triggers: Fan out notifications on new Announcements & Assignments.
 */
exports.onAnnouncementCreated = (0, firestore_1.onDocumentCreated)("announcements/{id}", async (event) => {
    const data = event.data?.data();
    if (!data)
        return;
    await broadcastToMatchingUsers({
        title: `Announcement: ${data.title}`,
        body: String(data.body || "").slice(0, 140),
        type: "announcement",
        link: "/dashboard",
        department: data.targetDepartment || undefined,
        semester: data.targetSemester || undefined,
    });
});
exports.onAssignmentCreated = (0, firestore_1.onDocumentCreated)("assignments/{id}", async (event) => {
    const data = event.data?.data();
    if (!data)
        return;
    await broadcastToMatchingUsers({
        title: `New Assignment: ${data.title}`,
        body: `${data.subjectName || "Subject"} — Due ${data.dueDate || "soon"}`,
        type: "assignment",
        link: "/dashboard/assignments",
        department: data.department || undefined,
        semester: data.semester || undefined,
    });
});
/**
 * 7. Scheduled Cloud Function: Next-class reminder check every 15 minutes.
 */
exports.sendUpcomingClassReminders = (0, scheduler_1.onSchedule)("every 15 minutes", async () => {
    const now = new Date();
    const dayOfWeek = now.getDay();
    const in15Min = new Date(now.getTime() + 15 * 60 * 1000);
    const hh = String(in15Min.getHours()).padStart(2, "0");
    const mm = String(in15Min.getMinutes()).padStart(2, "0");
    const targetWindowStart = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
    const targetWindowEnd = `${hh}:${mm}`;
    const slotsSnap = await db
        .collection("timetables")
        .where("dayOfWeek", "==", dayOfWeek)
        .get();
    for (const slotDoc of slotsSnap.docs) {
        const slot = slotDoc.data();
        const startTime = String(slot.startTime || "");
        if (startTime >= targetWindowStart && startTime <= targetWindowEnd) {
            await broadcastToMatchingUsers({
                title: `Upcoming Class: ${slot.subjectName}`,
                body: `Starts at ${slot.startTime} in ${slot.classroomName || "assigned room"} (${slot.facultyName || "Faculty"})`,
                type: "class_reminder",
                link: "/dashboard/timetable",
                department: slot.department || undefined,
                semester: slot.semester || undefined,
            });
        }
    }
});
//# sourceMappingURL=index.js.map
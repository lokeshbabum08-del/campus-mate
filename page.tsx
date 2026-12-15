"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardList,
  Clock,
  ExternalLink,
  FileUp,
  Loader2,
  Plus,
  Search,
  Trash2,
} from "lucide-react";
import { PortalShell } from "@/components/layout/portal-shell";
import { useAuth } from "@/components/providers/auth-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  createRecord,
  deleteRecord,
  subscribeCollection,
  updateRecord,
  upsertRecord,
  where,
} from "@/lib/firebase/firestore";
import { uploadAssignmentSubmission } from "@/lib/firebase/storage";
import type {
  AssignmentRecord,
  StudentAssignmentRecord,
  SubmissionRecord,
} from "@/lib/types/campus";

type SubmissionFormProps = {
  assignment: AssignmentRecord;
  modeMap: Record<string, "file" | "text" | "url">;
  setModeMap: React.Dispatch<React.SetStateAction<Record<string, "file" | "text" | "url">>>;
  selectedFiles: Record<string, File | null>;
  setSelectedFiles: React.Dispatch<React.SetStateAction<Record<string, File | null>>>;
  textMap: Record<string, string>;
  setTextMap: React.Dispatch<React.SetStateAction<Record<string, string>>>;
  urlMap: Record<string, string>;
  setUrlMap: React.Dispatch<React.SetStateAction<Record<string, string>>>;
  notesMap: Record<string, string>;
  setNotesMap: React.Dispatch<React.SetStateAction<Record<string, string>>>;
  uploadingId: string | null;
  onSubmit: (assignment: AssignmentRecord) => void;
  onCancel?: () => void;
};

function isPermissionDenied(error: unknown) {
  if (!(error instanceof Error)) return false;
  return (
    ("code" in error && error.code === "permission-denied") ||
    error.message.toLowerCase().includes("missing or insufficient permissions")
  );
}

function SubmissionForm({
  assignment,
  modeMap,
  setModeMap,
  selectedFiles,
  setSelectedFiles,
  textMap,
  setTextMap,
  urlMap,
  setUrlMap,
  notesMap,
  setNotesMap,
  uploadingId,
  onSubmit,
  onCancel,
}: SubmissionFormProps) {
  const modes = assignment.submissionModes?.length
    ? assignment.submissionModes
    : (["file"] as Array<"file" | "text" | "url">);
  const mode = modeMap[assignment.id] || modes[0];

  return (
    <div className="space-y-3 rounded-xl border border-border/60 bg-background/40 p-4">
      {modes.length > 1 && (
        <div className="flex flex-wrap gap-2">
          {modes.map((item) => (
            <Button
              key={item}
              type="button"
              size="sm"
              variant={mode === item ? "default" : "outline"}
              onClick={() =>
                setModeMap((prev) => ({ ...prev, [assignment.id]: item }))
              }
              className="capitalize"
            >
              {item === "url" ? "Project URL" : item}
            </Button>
          ))}
        </div>
      )}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-12 sm:items-end">
        {mode === "file" && (
          <div className="sm:col-span-5 space-y-1.5">
            <Label htmlFor={`file-${assignment.id}`}>Upload Assignment File</Label>
            <Input
              id={`file-${assignment.id}`}
              type="file"
              onChange={(event) =>
                setSelectedFiles((prev) => ({
                  ...prev,
                  [assignment.id]: event.target.files?.[0] || null,
                }))
              }
            />
            {selectedFiles[assignment.id] && (
              <p className="text-xs text-muted-foreground">
                Selected: {selectedFiles[assignment.id]?.name}
              </p>
            )}
          </div>
        )}
        {mode === "text" && (
          <div className="sm:col-span-5 space-y-1.5">
            <Label htmlFor={`text-${assignment.id}`}>Assignment Response</Label>
            <Textarea
              id={`text-${assignment.id}`}
              placeholder="Write your answer or paste formatted text..."
              value={textMap[assignment.id] || ""}
              onChange={(event) =>
                setTextMap((prev) => ({
                  ...prev,
                  [assignment.id]: event.target.value,
                }))
              }
            />
          </div>
        )}
        {mode === "url" && (
          <div className="sm:col-span-5 space-y-1.5">
            <Label htmlFor={`url-${assignment.id}`}>Project URL</Label>
            <Input
              id={`url-${assignment.id}`}
              type="url"
              placeholder="https://..."
              value={urlMap[assignment.id] || ""}
              onChange={(event) =>
                setUrlMap((prev) => ({
                  ...prev,
                  [assignment.id]: event.target.value,
                }))
              }
            />
          </div>
        )}
        <div className="sm:col-span-4 space-y-1.5">
          <Label htmlFor={`note-${assignment.id}`}>Submission Notes (Optional)</Label>
          <Input
            id={`note-${assignment.id}`}
            placeholder="Any remarks for faculty..."
            value={notesMap[assignment.id] || ""}
            onChange={(event) =>
              setNotesMap((prev) => ({ ...prev, [assignment.id]: event.target.value }))
            }
          />
        </div>
        <div className="sm:col-span-3 flex gap-2">
          {onCancel && (
            <Button type="button" variant="outline" className="flex-1" onClick={onCancel}>
              Cancel
            </Button>
          )}
          <Button
            type="button"
            className="flex-1 gap-2"
            disabled={uploadingId === assignment.id}
            onClick={() => onSubmit(assignment)}
          >
            {uploadingId === assignment.id ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Saving...
              </>
            ) : (
              <>
                <FileUp className="h-4 w-4" />
                Submit Work
              </>
            )}
          </Button>
        </div>
      </div>
    </div>
  );
}

export default function AssignmentsPage() {
  const { firebaseUser, profile } = useAuth();
  const [assignments, setAssignments] = useState<AssignmentRecord[]>([]);
  const [submissions, setSubmissions] = useState<SubmissionRecord[]>([]);
  const [studentAssignments, setStudentAssignments] = useState<StudentAssignmentRecord[]>([]);
  const [tab, setTab] = useState<"pending" | "completed">("pending");
  const [selectedFiles, setSelectedFiles] = useState<Record<string, File | null>>({});
  const [notesMap, setNotesMap] = useState<Record<string, string>>({});
  const [textMap, setTextMap] = useState<Record<string, string>>({});
  const [urlMap, setUrlMap] = useState<Record<string, string>>({});
  const [modeMap, setModeMap] = useState<Record<string, "file" | "text" | "url">>({});
  const [searchTerm, setSearchTerm] = useState("");
  const [subjectFilter, setSubjectFilter] = useState("all");
  const [resubmittingId, setResubmittingId] = useState<string | null>(null);
  const [uploadingId, setUploadingId] = useState<string | null>(null);
  const [feedbackMsg, setFeedbackMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [showStudentAssignmentForm, setShowStudentAssignmentForm] = useState(false);
  const [savingStudentAssignment, setSavingStudentAssignment] = useState(false);
  const [updatingStudentAssignmentId, setUpdatingStudentAssignmentId] = useState<string | null>(null);
  const [studentAssignmentMessage, setStudentAssignmentMessage] = useState<string | null>(null);
  const [studentAssignmentError, setStudentAssignmentError] = useState<string | null>(null);
  const [studentAssignmentDraft, setStudentAssignmentDraft] = useState({
    title: "",
    subjectName: "",
    dueDate: "",
    description: "",
  });

  const writeStudentAssignmentFallback = async (
    action: "create" | "toggle" | "delete",
    data: Record<string, string | boolean>
  ) => {
    if (!firebaseUser) throw new Error("Please sign in again to manage assignments.");
    const token = await firebaseUser.getIdToken();
    const response = await fetch("/api/campus/student-assignments", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ action, ...data }),
    });
    const result = (await response.json()) as { id?: string; error?: string };
    if (!response.ok) {
      throw new Error(result.error || "Could not save your assignment.");
    }
    return result;
  };

  useEffect(() => {
    if (!firebaseUser) return;
    const unsub1 = subscribeCollection<AssignmentRecord>("assignments", [], (items) => {
      const filtered = items.filter((a) => {
        if (profile?.role === "student") {
          if (profile.department && a.department && a.department !== profile.department) return false;
          if (profile.semester && a.semester && a.semester !== profile.semester) return false;
        }
        return true;
      });
      filtered.sort((a, b) => a.dueDate.localeCompare(b.dueDate));
      setAssignments(filtered);
    });
    const unsub2 = subscribeCollection<SubmissionRecord>(
      "submissions",
      [where("studentUid", "==", firebaseUser.uid)],
      setSubmissions
    );
    const unsub3 =
      profile?.role === "student"
        ? subscribeCollection<StudentAssignmentRecord>(
            "student_assignments",
            [where("studentUid", "==", firebaseUser.uid)],
            (items) => {
              items.sort((a, b) => a.dueDate.localeCompare(b.dueDate));
              setStudentAssignments(items);
            },
            (error) => setStudentAssignmentError(error.message)
          )
        : () => {};
    return () => {
      unsub1();
      unsub2();
      unsub3();
    };
  }, [firebaseUser, profile?.department, profile?.role, profile?.semester]);

  const handleCreateStudentAssignment = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!firebaseUser) return;

    setSavingStudentAssignment(true);
    setStudentAssignmentError(null);
    setStudentAssignmentMessage(null);
    try {
      const assignmentData = {
        studentUid: firebaseUser.uid,
        title: studentAssignmentDraft.title.trim(),
        subjectName: studentAssignmentDraft.subjectName.trim() || "Personal",
        dueDate: studentAssignmentDraft.dueDate,
        description: studentAssignmentDraft.description.trim(),
        completed: false,
      };
      try {
        await createRecord("student_assignments", assignmentData);
      } catch (error: unknown) {
        if (!isPermissionDenied(error)) throw error;
        const result = await writeStudentAssignmentFallback("create", assignmentData);
        const assignmentId = result.id;
        if (assignmentId) {
          setStudentAssignments((items) =>
            [...items, { id: assignmentId, ...assignmentData }].sort((a, b) =>
              a.dueDate.localeCompare(b.dueDate)
            )
          );
        }
      }
      setStudentAssignmentDraft({ title: "", subjectName: "", dueDate: "", description: "" });
      setShowStudentAssignmentForm(false);
      setStudentAssignmentMessage("Assignment added to your personal list.");
    } catch (error: unknown) {
      setStudentAssignmentError(
        error instanceof Error ? error.message : "Could not add your assignment."
      );
    } finally {
      setSavingStudentAssignment(false);
    }
  };

  const handleToggleStudentAssignment = async (assignment: StudentAssignmentRecord) => {
    setUpdatingStudentAssignmentId(assignment.id);
    setStudentAssignmentError(null);
    setStudentAssignmentMessage(null);
    try {
      const completed = !assignment.completed;
      try {
        await updateRecord("student_assignments", assignment.id, { completed });
      } catch (error: unknown) {
        if (!isPermissionDenied(error)) throw error;
        await writeStudentAssignmentFallback("toggle", {
          assignmentId: assignment.id,
          completed,
        });
        setStudentAssignments((items) =>
          items.map((item) => (item.id === assignment.id ? { ...item, completed } : item))
        );
      }
    } catch (error: unknown) {
      setStudentAssignmentError(
        error instanceof Error ? error.message : "Could not update your assignment."
      );
    } finally {
      setUpdatingStudentAssignmentId(null);
    }
  };

  const handleDeleteStudentAssignment = async (assignment: StudentAssignmentRecord) => {
    setUpdatingStudentAssignmentId(assignment.id);
    setStudentAssignmentError(null);
    setStudentAssignmentMessage(null);
    try {
      try {
        await deleteRecord("student_assignments", assignment.id);
      } catch (error: unknown) {
        if (!isPermissionDenied(error)) throw error;
        await writeStudentAssignmentFallback("delete", { assignmentId: assignment.id });
        setStudentAssignments((items) => items.filter((item) => item.id !== assignment.id));
      }
      setStudentAssignmentMessage(`Removed "${assignment.title}" from your personal list.`);
    } catch (error: unknown) {
      setStudentAssignmentError(
        error instanceof Error ? error.message : "Could not delete your assignment."
      );
    } finally {
      setUpdatingStudentAssignmentId(null);
    }
  };

  const submissionByAssignment = useMemo(() => {
    const map = new Map<string, SubmissionRecord>();
    submissions.forEach((s) => map.set(s.assignmentId, s));
    return map;
  }, [submissions]);

  const pendingList = useMemo(
    () => assignments.filter((a) => !submissionByAssignment.has(a.id)),
    [assignments, submissionByAssignment]
  );
  const completedList = useMemo(
    () => assignments.filter((a) => submissionByAssignment.has(a.id)),
    [assignments, submissionByAssignment]
  );
  const overdueCount = useMemo(
    () =>
      pendingList.filter(
        (assignment) =>
          new Date(assignment.dueDate).getTime() < Date.now()
      ).length,
    [pendingList]
  );
  const pendingStudentAssignments = useMemo(
    () => studentAssignments.filter((assignment) => !assignment.completed),
    [studentAssignments]
  );
  const completedStudentAssignments = useMemo(
    () => studentAssignments.filter((assignment) => assignment.completed),
    [studentAssignments]
  );
  const isPersonalAssignmentOverdue = (assignment: StudentAssignmentRecord) =>
    !assignment.completed &&
    new Date(`${assignment.dueDate}T23:59:59`).getTime() < Date.now();
  const totalAssignmentCount = assignments.length + studentAssignments.length;
  const pendingAssignmentCount = pendingList.length + pendingStudentAssignments.length;
  const completedAssignmentCount = completedList.length + completedStudentAssignments.length;
  const totalOverdueCount =
    overdueCount + pendingStudentAssignments.filter(isPersonalAssignmentOverdue).length;
  const subjectNames = useMemo(
    () =>
      Array.from(
        new Set([
          ...assignments.map((assignment) => assignment.subjectName),
          ...studentAssignments.map((assignment) => assignment.subjectName),
        ])
      ).sort(),
    [assignments, studentAssignments]
  );

  const visibleList = useMemo(() => {
    const source = tab === "pending" ? pendingList : completedList;
    const normalizedSearch = searchTerm.trim().toLowerCase();
    return source.filter((assignment) => {
      const matchesSubject =
        subjectFilter === "all" || assignment.subjectName === subjectFilter;
      const matchesSearch =
        !normalizedSearch ||
        assignment.title.toLowerCase().includes(normalizedSearch) ||
        assignment.subjectName.toLowerCase().includes(normalizedSearch) ||
        assignment.facultyName.toLowerCase().includes(normalizedSearch);
      return matchesSubject && matchesSearch;
    });
  }, [completedList, pendingList, searchTerm, subjectFilter, tab]);
  const visibleStudentAssignments = useMemo(() => {
    const source = tab === "pending" ? pendingStudentAssignments : completedStudentAssignments;
    const normalizedSearch = searchTerm.trim().toLowerCase();
    return source.filter((assignment) => {
      const matchesSubject =
        subjectFilter === "all" || assignment.subjectName === subjectFilter;
      const matchesSearch =
        !normalizedSearch ||
        assignment.title.toLowerCase().includes(normalizedSearch) ||
        assignment.subjectName.toLowerCase().includes(normalizedSearch) ||
        assignment.description.toLowerCase().includes(normalizedSearch);
      return matchesSubject && matchesSearch;
    });
  }, [
    completedStudentAssignments,
    pendingStudentAssignments,
    searchTerm,
    subjectFilter,
    tab,
  ]);

  const handleUpload = async (assignment: AssignmentRecord) => {
    if (!firebaseUser) return;
    const mode =
      modeMap[assignment.id] ||
      assignment.submissionModes?.[0] ||
      "file";

    setFeedbackMsg(null);
    setUploadingId(assignment.id);
    try {
      const submissionDocId = `${assignment.id}_${firebaseUser.uid}`;
      let submissionData: Record<string, unknown> = {
        assignmentId: assignment.id,
        studentUid: firebaseUser.uid,
        studentUsn: profile?.usn || "",
        studentName: profile?.displayName || firebaseUser.displayName || "Student",
        notes: notesMap[assignment.id] || "",
        status: "submitted",
        submittedAt: new Date().toISOString(),
        submissionMode: mode,
      };

      if (mode === "file") {
        const file = selectedFiles[assignment.id];
        if (!file) throw new Error("Please choose a valid file before submitting.");
        const uploaded = await uploadAssignmentSubmission(assignment.id, firebaseUser.uid, file);
        submissionData = {
          ...submissionData,
          fileName: uploaded.fileName,
          fileUrl: uploaded.fileUrl,
          storagePath: uploaded.storagePath,
          fileSize: uploaded.fileSize,
        };
      } else if (mode === "text") {
        const text = textMap[assignment.id]?.trim();
        if (!text) throw new Error("Enter your assignment response before submitting.");
        submissionData = {
          ...submissionData,
          submissionText: text,
          fileName: "",
          fileUrl: "",
          storagePath: "",
          fileSize: 0,
        };
      } else {
        const projectUrl = urlMap[assignment.id]?.trim();
        if (!projectUrl) throw new Error("Enter a project URL before submitting.");
        submissionData = {
          ...submissionData,
          projectUrl,
          fileName: "Project URL",
          fileUrl: projectUrl,
          storagePath: "",
          fileSize: 0,
        };
      }

      await upsertRecord("submissions", submissionDocId, submissionData);
      setSelectedFiles((prev) => ({ ...prev, [assignment.id]: null }));
      setResubmittingId(null);
      setFeedbackMsg({
        type: "ok",
        text: `Submitted "${assignment.title}" successfully.`,
      });
    } catch (err: unknown) {
      setFeedbackMsg({
        type: "err",
        text: err instanceof Error ? err.message : "Failed to upload assignment.",
      });
    } finally {
      setUploadingId(null);
    }
  };

  const getDeadlineHoursLeft = (dueDate: string) => {
    const diffMs = new Date(dueDate).getTime() - Date.now();
    return Math.round(diffMs / (1000 * 60 * 60));
  };

  return (
    <PortalShell
      pageTitle="Assignment Manager"
      pageSubtitle="Submit coursework securely to Firebase Storage and track approaching deadlines"
    >
      {profile?.role === "student" && (
        <Card className="campus-glass-card">
          <CardHeader className="flex flex-row items-start justify-between gap-3">
            <div>
              <CardTitle>My Assignments</CardTitle>
              <CardDescription>
                Add your own coursework privately. These assignments are included in the totals and lists below.
              </CardDescription>
            </div>
            <Button
              type="button"
              className="shrink-0 gap-2"
              onClick={() => {
                setStudentAssignmentError(null);
                setStudentAssignmentMessage(null);
                setShowStudentAssignmentForm((open) => !open);
              }}
            >
              <Plus className="h-4 w-4" />
              Add Assignment
            </Button>
          </CardHeader>
          <CardContent className="space-y-4">
            {showStudentAssignmentForm && (
              <form
                onSubmit={handleCreateStudentAssignment}
                className="grid gap-3 rounded-xl border border-border/60 bg-background/40 p-4 sm:grid-cols-2"
              >
                <div className="space-y-1.5">
                  <Label htmlFor="student-assignment-title">Assignment title</Label>
                  <Input
                    id="student-assignment-title"
                    required
                    maxLength={120}
                    value={studentAssignmentDraft.title}
                    onChange={(event) =>
                      setStudentAssignmentDraft((draft) => ({ ...draft, title: event.target.value }))
                    }
                    placeholder="e.g. Complete data structures worksheet"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="student-assignment-subject">Subject (optional)</Label>
                  <Input
                    id="student-assignment-subject"
                    maxLength={80}
                    value={studentAssignmentDraft.subjectName}
                    onChange={(event) =>
                      setStudentAssignmentDraft((draft) => ({
                        ...draft,
                        subjectName: event.target.value,
                      }))
                    }
                    placeholder="e.g. Data Structures"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="student-assignment-due-date">Due date</Label>
                  <Input
                    id="student-assignment-due-date"
                    type="date"
                    required
                    value={studentAssignmentDraft.dueDate}
                    onChange={(event) =>
                      setStudentAssignmentDraft((draft) => ({ ...draft, dueDate: event.target.value }))
                    }
                  />
                </div>
                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="student-assignment-description">Notes (optional)</Label>
                  <Textarea
                    id="student-assignment-description"
                    maxLength={1000}
                    value={studentAssignmentDraft.description}
                    onChange={(event) =>
                      setStudentAssignmentDraft((draft) => ({
                        ...draft,
                        description: event.target.value,
                      }))
                    }
                    placeholder="Add instructions or a reminder..."
                  />
                </div>
                <div className="flex gap-2 sm:col-span-2">
                  <Button type="submit" disabled={savingStudentAssignment} className="gap-2">
                    {savingStudentAssignment && <Loader2 className="h-4 w-4 animate-spin" />}
                    {savingStudentAssignment ? "Saving..." : "Save Assignment"}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setShowStudentAssignmentForm(false)}
                  >
                    Cancel
                  </Button>
                </div>
              </form>
            )}

            {studentAssignmentError && (
              <p role="alert" className="text-sm text-red-300">{studentAssignmentError}</p>
            )}
            {studentAssignmentMessage && (
              <p role="status" className="text-sm text-emerald-300">{studentAssignmentMessage}</p>
            )}

            {studentAssignments.length > 0 && (
              <p className="text-sm text-muted-foreground">
                {studentAssignments.length} personal {studentAssignments.length === 1 ? "assignment" : "assignments"} ·{" "}
                {pendingStudentAssignments.length} pending · {completedStudentAssignments.length} completed
              </p>
            )}
          </CardContent>
        </Card>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          { label: "Total", value: totalAssignmentCount, color: "text-blue-300" },
          { label: "Pending", value: pendingAssignmentCount, color: "text-amber-300" },
          { label: "Completed", value: completedAssignmentCount, color: "text-emerald-300" },
          { label: "Overdue", value: totalOverdueCount, color: "text-red-300" },
        ].map((item) => (
          <Card key={item.label} className="campus-glass-card">
            <CardContent className="p-4">
              <p className="text-xs text-muted-foreground">{item.label}</p>
              <p className={`mt-1 text-2xl font-bold ${item.color}`}>{item.value}</p>
            </CardContent>
          </Card>
        ))}
      </div>

      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap gap-2">
          <Button variant={tab === "pending" ? "default" : "outline"} onClick={() => setTab("pending")}>
            Pending ({pendingAssignmentCount})
          </Button>
          <Button variant={tab === "completed" ? "default" : "outline"} onClick={() => setTab("completed")}>
            Completed ({completedAssignmentCount})
          </Button>
        </div>
        <div className="flex flex-col gap-2 sm:flex-row">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              className="pl-9 sm:w-64"
              placeholder="Search assignments..."
              value={searchTerm}
              onChange={(event) => setSearchTerm(event.target.value)}
            />
          </div>
          <select
            className="h-10 rounded-xl border border-input bg-background px-3 text-sm"
            value={subjectFilter}
            onChange={(event) => setSubjectFilter(event.target.value)}
          >
            <option value="all">All subjects</option>
            {subjectNames.map((subject) => (
              <option key={subject} value={subject}>{subject}</option>
            ))}
          </select>
        </div>
      </div>

      {feedbackMsg && (
        <div
          className={`rounded-xl border p-4 text-sm ${
            feedbackMsg.type === "ok"
              ? "border-emerald-500/40 bg-emerald-950/30 text-emerald-200"
              : "border-destructive/40 bg-destructive/10 text-red-200"
          }`}
        >
          {feedbackMsg.text}
        </div>
      )}

      {visibleList.length === 0 && visibleStudentAssignments.length === 0 ? (
        <Card>
          <CardContent className="p-10 text-center text-sm text-muted-foreground">
            {tab === "pending"
              ? "No pending assignments right now."
              : "You have not completed or submitted any assignments yet."}
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-4">
          {visibleStudentAssignments.map((assignment) => {
            const isOverdue = isPersonalAssignmentOverdue(assignment);
            return (
              <Card key={assignment.id} className="campus-glass-card">
                <CardHeader className="pb-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <ClipboardList className="h-4 w-4 text-blue-400" />
                        <CardTitle>{assignment.title}</CardTitle>
                        {assignment.subjectName !== "Personal" && (
                          <Badge variant="outline">{assignment.subjectName}</Badge>
                        )}
                        <Badge variant="secondary">Personal</Badge>
                        {assignment.completed ? (
                          <Badge variant="success" className="gap-1">
                            <CheckCircle2 className="h-3 w-3" />
                            Completed
                          </Badge>
                        ) : isOverdue ? (
                          <Badge variant="destructive">Past Due</Badge>
                        ) : null}
                      </div>
                      <CardDescription>Added by you · Personal assignment</CardDescription>
                    </div>
                    <div className="inline-flex items-center gap-1.5 rounded-lg border border-border/60 bg-background/60 px-3 py-1.5 text-xs font-semibold text-blue-300">
                      <Clock className="h-3.5 w-3.5" />
                      Due: {new Date(`${assignment.dueDate}T00:00:00`).toLocaleDateString()}
                    </div>
                  </div>
                </CardHeader>
                <CardContent className="flex flex-wrap items-end justify-between gap-4">
                  {assignment.description ? (
                    <p className="whitespace-pre-line text-sm leading-relaxed text-muted-foreground">
                      {assignment.description}
                    </p>
                  ) : <span />}
                  <div className="flex gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={updatingStudentAssignmentId === assignment.id}
                      onClick={() => void handleToggleStudentAssignment(assignment)}
                    >
                      {assignment.completed ? "Reopen" : "Mark done"}
                    </Button>
                    <Button
                      type="button"
                      size="icon"
                      variant="outline"
                      aria-label={`Delete ${assignment.title}`}
                      disabled={updatingStudentAssignmentId === assignment.id}
                      onClick={() => void handleDeleteStudentAssignment(assignment)}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                </CardContent>
              </Card>
            );
          })}
          {visibleList.map((assignment) => {
            const existingSub = submissionByAssignment.get(assignment.id);
            const hoursLeft = getDeadlineHoursLeft(assignment.dueDate);
            const isApproaching = !existingSub && hoursLeft >= 0 && hoursLeft <= 48;
            const isOverdue = !existingSub && hoursLeft < 0;

            return (
              <Card key={assignment.id} className="campus-glass-card">
                <CardHeader className="pb-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <ClipboardList className="h-4 w-4 text-blue-400" />
                        <CardTitle>{assignment.title}</CardTitle>
                        <Badge variant="outline">{assignment.subjectName}</Badge>
                        {assignment.category && (
                          <Badge variant="outline" className="capitalize">
                            {assignment.category}
                          </Badge>
                        )}
                        {isApproaching && (
                          <Badge variant="warning" className="gap-1">
                            <AlertTriangle className="h-3 w-3" />
                            Due in {hoursLeft}h
                          </Badge>
                        )}
                        {isOverdue && <Badge variant="destructive">Past Due</Badge>}
                        {existingSub && (
                          <Badge variant="success" className="gap-1">
                            <CheckCircle2 className="h-3 w-3" />
                            {existingSub.status === "graded" ? `Graded: ${existingSub.grade}` : "Submitted"}
                          </Badge>
                        )}
                      </div>
                      <CardDescription>
                        Faculty: {assignment.facultyName} • Max Marks: {assignment.maxMarks}
                      </CardDescription>
                    </div>
                    <div className="inline-flex items-center gap-1.5 rounded-lg border border-border/60 bg-background/60 px-3 py-1.5 text-xs font-semibold text-blue-300">
                      <Clock className="h-3.5 w-3.5" />
                      Due: {new Date(assignment.dueDate).toLocaleString()}
                    </div>
                  </div>
                </CardHeader>

                <CardContent className="space-y-4">
                  <p className="text-sm text-muted-foreground leading-relaxed whitespace-pre-line">
                    {assignment.description}
                  </p>

                  {existingSub ? (
                    resubmittingId === assignment.id ? (
                      <SubmissionForm
                        assignment={assignment}
                        modeMap={modeMap}
                        setModeMap={setModeMap}
                        selectedFiles={selectedFiles}
                        setSelectedFiles={setSelectedFiles}
                        textMap={textMap}
                        setTextMap={setTextMap}
                        urlMap={urlMap}
                        setUrlMap={setUrlMap}
                        notesMap={notesMap}
                        setNotesMap={setNotesMap}
                        uploadingId={uploadingId}
                        onSubmit={handleUpload}
                        onCancel={() => setResubmittingId(null)}
                      />
                    ) : (
                      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-500/30 bg-emerald-950/20 p-4 text-xs">
                        <div className="space-y-1">
                          <p className="font-bold text-emerald-300">
                            {existingSub.submissionMode === "text"
                              ? "Text Response Submitted"
                              : existingSub.submissionMode === "url"
                                ? "Project URL Submitted"
                                : `Uploaded File: ${existingSub.fileName}`}
                          </p>
                          {existingSub.submissionMode === "text" && existingSub.submissionText && (
                            <p className="max-w-2xl whitespace-pre-wrap text-foreground">{existingSub.submissionText}</p>
                          )}
                          {existingSub.submissionMode === "url" && existingSub.projectUrl && (
                            <a className="block text-blue-300 hover:underline" href={existingSub.projectUrl} target="_blank" rel="noreferrer">
                              {existingSub.projectUrl}
                            </a>
                          )}
                          <p className="text-muted-foreground">
                            Submitted on {existingSub.submittedAt ? new Date(existingSub.submittedAt).toLocaleString() : "recently"}
                          </p>
                          {existingSub.notes && (
                            <p className="text-foreground">Notes: {existingSub.notes}</p>
                          )}
                          {existingSub.feedback && (
                            <p className="text-foreground">Faculty Feedback: {existingSub.feedback}</p>
                          )}
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {existingSub.submissionMode === "file" && existingSub.fileUrl && (
                            <a
                              href={existingSub.fileUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 px-3 py-1.5 font-semibold text-emerald-300 hover:bg-emerald-500/10"
                            >
                              View Submission
                              <ExternalLink className="h-3.5 w-3.5" />
                            </a>
                          )}
                          {existingSub.status !== "graded" && (
                            <Button variant="outline" size="sm" onClick={() => setResubmittingId(assignment.id)}>
                              Resubmit
                            </Button>
                          )}
                        </div>
                      </div>
                    )
                  ) : (
                    <SubmissionForm
                      assignment={assignment}
                      modeMap={modeMap}
                      setModeMap={setModeMap}
                      selectedFiles={selectedFiles}
                      setSelectedFiles={setSelectedFiles}
                      textMap={textMap}
                      setTextMap={setTextMap}
                      urlMap={urlMap}
                      setUrlMap={setUrlMap}
                      notesMap={notesMap}
                      setNotesMap={setNotesMap}
                      uploadingId={uploadingId}
                      onSubmit={handleUpload}
                    />
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </PortalShell>
  );
}

# CareerOS Firestore Security Specification

## 1. Data Invariants
1. **Non-Enumerable Student Records**: `allow list` on `/students/{studentId}` is strictly `false`, preventing scraping or enumeration of student profiles.
2. **High-Entropy Capability Keying**: Student profiles and subcollections are keyed by an application-generated `COS-...` Student ID (`^COS-[A-Z0-9]{6,32}$`) validated on every single-document read/write and child query.
3. **Master Gate Parent Existence**: Subcollections under `/students/{studentId}` require the parent student document to exist (`exists(...)`) and match `studentId`; nested subcollections under `careerPlans/{planId}` require the parent plan document to exist (`exists(...)`) and match `studentId`.
4. **Immutable Ownership & Timestamps**: `studentId`, `createdAt`, `startedAt`, and `planId` (on child docs) cannot change after creation. `createdAt`, `updatedAt`, and `submittedAt` must strictly equal `request.time`.
5. **Strict Payload Boundaries & Keys**: All writes enforce `keys().hasAll(...)` and `keys().hasOnly(...)` on create, `affectedKeys().hasOnly(...)` on action-based updates, bounded array lengths, and bounded string sizes.
6. **Immutable Submission History & Parent Gates**: Project submissions in `/students/{studentId}/projectSubmissions/{submissionId}` verify both parent student existence and parent `/students/{studentId}/projects/{projectId}` existence, are append-only (`allow update, delete: if false`), and enforce monotonic `submissionCount` increments on the parent project document.
7. **Immutable Evaluation Reports**: AI evaluation reports in `/students/{studentId}/projectEvaluations/{evaluationId}` strictly require valid `studentId`, `submissionId`, and `projectId` parent documents (`exists(...)`), enforce `overallScore` in `0..100`, `evaluatedAt == request.time`, and disallow updates or deletions (`allow update, delete: if false`).

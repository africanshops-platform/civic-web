import { useQuery, useMutation, useQueryClient } from 'react-query';
import { toast } from 'app/shared-components/toast';
import { Api } from 'app/configs/data/client/RepositoryClient';
import { AuthApi } from 'app/configs/data/client/RepositoryAuthClient';

const say = (e, fallback) => e?.response?.data?.message || fallback;

// Public: anyone can look at the approved schools.
export function useSchools(params = {}) {
  return useQuery(['edu-schools', params], () => Api().get('/education/schools', { params }), { keepPreviousData: true, staleTime: 60 * 1000 });
}

export function useSchool(id) {
  return useQuery(['edu-school', id], () => Api().get(`/education/schools/${id}`), { enabled: Boolean(id), staleTime: 60 * 1000 });
}

// The signed-in parent or student.
export function useMyChildren() {
  return useQuery(['edu-children'], () => AuthApi().get('/education/parent/children'), { staleTime: 30 * 1000 });
}

// Published class notes of one child's class (civic-63 E4-a). A 404 means the school has not switched notes on, and the section hides.
export function useChildNotes(studentId) {
  return useQuery(['edu-child-notes', studentId], () => AuthApi().get(`/education/parent/child/${studentId}/notes`), { enabled: Boolean(studentId), staleTime: 60 * 1000, retry: false });
}
// The exams of one child's class, with the child's own state and score (civic-64 E4-c). A 404 means exams are not switched on.
export function useChildExams(studentId) {
  return useQuery(['edu-child-exams', studentId], () => AuthApi().get(`/education/parent/child/${studentId}/exams`), { enabled: Boolean(studentId), staleTime: 60 * 1000, retry: false });
}

export const loadChildNote = (studentId, noteId) => AuthApi().get(`/education/parent/child/${studentId}/notes/${noteId}`).then((r) => r.data);

// Timetable and arrivals for one child (civic-62 E3-e). `retry: false`: a 404 means the school has not switched the feature on, and the sections hide.
export function useChildTimetable(studentId) {
  return useQuery(['edu-child-timetable', studentId], () => AuthApi().get(`/education/parent/child/${studentId}/timetable`), { enabled: Boolean(studentId), staleTime: 60 * 1000, retry: false });
}

export function useChildGate(studentId) {
  return useQuery(['edu-child-gate', studentId], () => AuthApi().get(`/education/parent/child/${studentId}/gate`), { enabled: Boolean(studentId), staleTime: 30 * 1000, retry: false });
}

export function useChildRecord(studentId) {
  return useQuery(['edu-child', studentId], () => AuthApi().get(`/education/parent/child/${studentId}`), { enabled: Boolean(studentId), staleTime: 30 * 1000 });
}

export function useParentAnnouncements(params = {}) {
  return useQuery(['edu-announcements', params], () => AuthApi().get('/education/parent/announcements', { params }), { keepPreviousData: true, staleTime: 30 * 1000 });
}

export function useMyApplications() {
  return useQuery(['edu-my-applications'], () => AuthApi().get('/education/student/applications'), { staleTime: 30 * 1000 });
}

export function useRedeemCode() {
  const qc = useQueryClient();
  return useMutation((code) => AuthApi().post('/education/guardian/redeem', { code }), {
    onSuccess: () => {
      toast.success('Your child is now linked to your account.');
      qc.invalidateQueries(['edu-children']);
      qc.invalidateQueries(['edu-announcements']);
    },
    onError: (e) => toast.error(say(e, 'That code did not work. Check it, or ask the school for a new one.')),
  });
}

export function useApply() {
  const qc = useQueryClient();
  return useMutation((body) => AuthApi().post('/education/student/apply', body), {
    onSuccess: () => {
      toast.success('Application sent.');
      qc.invalidateQueries(['edu-my-applications']);
    },
    onError: (e) => toast.error(say(e, 'Could not send the application. Please try again.')),
  });
}

/** Is the school finder (map, facility and boarding filters, distance search) switched on in this environment? */
export function useFinderConfig() {
  return useQuery(['edu-finder-config'], () => Api().get('/education/finder-config'), { staleTime: 5 * 60 * 1000, retry: false, select: (res) => res.data });
}

// Admission for a ward (civic-61 E3-c): a guardian applies for a child in their household, takes the school's optional test and
// answers an offer. `retry: false` so a 404 (the feature is switched off here) shows at once.
export function useWardApplications() {
  return useQuery(['edu-ward-applications'], () => AuthApi().get('/education/admissions'), { staleTime: 15 * 1000, retry: false, select: (res) => res.data });
}

/** My household's children under 18, to apply for. Empty when household features are off. */
export function useChildrenToApplyFor() {
  return useQuery(['edu-household-children'], () => AuthApi().get('/household/dependants'), { staleTime: 60 * 1000, retry: false, select: (res) => (res.data?.items ?? []).filter((c) => !c.agedOut) });
}

export function useApplyForWard() {
  const qc = useQueryClient();
  return useMutation((body) => AuthApi().post('/education/admissions', body), {
    onSuccess: (res) => {
      toast.success(res.data?.aptitudeRequired ? 'Application sent. The school asks for a short test: open it under Applications for my child.' : 'Application sent.');
      qc.invalidateQueries(['edu-ward-applications']);
    },
    onError: (e) => toast.error(say(e, 'Could not send the application. Please try again.')),
  });
}

export function useWardAction() {
  const qc = useQueryClient();
  return useMutation(({ id, action, body }) => AuthApi().post(`/education/admissions/${id}/${action}`, body ?? {}), {
    onSuccess: () => qc.invalidateQueries(['edu-ward-applications']),
    onError: (e) => toast.error(say(e, 'That did not work. Please try again.')),
  });
}

export function useStartAptitude() {
  return useMutation((id) => AuthApi().post(`/education/admissions/${id}/aptitude/start`), { onError: (e) => toast.error(say(e, 'Could not start the test.')) });
}

// A child's own school login, managed by the guardian (civic-61 E3-d2). `retry: false`: a 404 means the platform switch is off, and the card hides.
export function useChildLogin(studentId) {
  return useQuery(['edu-child-login', studentId], () => AuthApi().get(`/education/parent/child/${studentId}/login`), { enabled: Boolean(studentId), staleTime: 15 * 1000, retry: false });
}

function useLoginAction(studentId, run, ok) {
  const qc = useQueryClient();
  return useMutation(run, {
    onSuccess: (res) => {
      if (ok) toast.success(ok);
      qc.invalidateQueries(['edu-child-login', studentId]);
      return res;
    },
    onError: (e) => toast.error(say(e, 'That did not work. Please try again.')),
  });
}

export const useTurnOnChildLogin = (studentId) => useLoginAction(studentId, (consent) => AuthApi().post(`/education/parent/child/${studentId}/login`, { consent }));
export const useResetChildLogin = (studentId) => useLoginAction(studentId, () => AuthApi().post(`/education/parent/child/${studentId}/login/reset`));
export const usePauseChildLogin = (studentId) => useLoginAction(studentId, () => AuthApi().put(`/education/parent/child/${studentId}/login/suspend`), 'The login is paused. Your child is signed out.');
export const useResumeChildLogin = (studentId) => useLoginAction(studentId, () => AuthApi().put(`/education/parent/child/${studentId}/login/resume`), 'The login is back on.');
export const useDeleteChildLogin = (studentId) => useLoginAction(studentId, () => AuthApi().delete(`/education/parent/child/${studentId}/login`), 'The login was deleted.');


// Tertiary admissions (civic-65): what a university offers, my applications with their documents checklist, and uploading documents.
export function useTertiaryProgrammes(schoolId) {
  return useQuery(['edu-tertiary-programmes', schoolId], () => Api().get(`/education/tertiary/schools/${schoolId}/programmes`), { enabled: Boolean(schoolId), staleTime: 60 * 1000, retry: false });
}

export function useMyTertiaryApplications() {
  return useQuery(['edu-tertiary-mine'], () => AuthApi().get('/education/tertiary/applications/mine'), { staleTime: 15 * 1000 });
}

export function useApplyTertiary() {
  const qc = useQueryClient();
  return useMutation((body) => AuthApi().post('/education/tertiary/applications', body), {
    onSuccess: () => {
      toast.success('Application sent. Now upload your documents.');
      qc.invalidateQueries(['edu-tertiary-mine']);
    },
    onError: (e) => toast.error(say(e, 'Your application could not be sent')),
  });
}

export function useUploadTertiaryDocument() {
  const qc = useQueryClient();
  return useMutation(({ applicationId, kind, base64 }) => AuthApi().post(`/education/tertiary/applications/${applicationId}/documents`, { kind, base64 }), {
    onSuccess: () => {
      toast.success('Document uploaded');
      qc.invalidateQueries(['edu-tertiary-mine']);
    },
    onError: (e) => toast.error(say(e, 'That document could not be uploaded')),
  });
}

// Tertiary student portal (civic-65, E5-b): course registration and the transcript.
export function useTertiaryCatalogue(termId) {
  return useQuery(['edu-tertiary-catalogue', termId], () => AuthApi().get('/education/tertiary/student/courses', { params: { termId } }), { staleTime: 15 * 1000, retry: false });
}

export function useTertiaryTranscript() {
  return useQuery(['edu-tertiary-transcript'], () => AuthApi().get('/education/tertiary/student/transcript'), { staleTime: 30 * 1000, retry: false });
}

function useCourseAction(path, done) {
  const qc = useQueryClient();
  return useMutation((body) => AuthApi().post(`/education/tertiary/student/courses/${path}`, body), {
    onSuccess: () => {
      toast.success(done);
      qc.invalidateQueries(['edu-tertiary-catalogue']);
    },
    onError: (e) => toast.error(say(e, 'That did not work')),
  });
}
export const useRegisterCourse = () => useCourseAction('register', 'Registered');
export const useDropCourse = () => useCourseAction('drop', 'Course dropped');

// Online classes (civic-66, E6-a)
export function useMyClasses() {
  return useQuery(['edu-tertiary-classes'], () => AuthApi().get('/education/tertiary/student/classes'), { staleTime: 30 * 1000, retry: false, refetchInterval: 60 * 1000 });
}

export function useJoinClass() {
  return useMutation(({ id, lowBandwidth }) => AuthApi().post(`/education/tertiary/student/classes/${id}/join`, { lowBandwidth }), {
    onError: (e) => toast.error(say(e, 'You cannot join this class right now')),
  });
}

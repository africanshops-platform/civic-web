import { useMutation, useQuery, useQueryClient } from 'react-query';
import { AuthApi } from 'app/configs/data/client/RepositoryAuthClient';

export const KYC_STATUS_KEY = ['kyc-status'];

// ─── raw API calls ────────────────────────────────────────────────────────────
const api = {
  getStatus:           ()  => AuthApi().get('/auth-user/kyc/status'),
  giveConsent:         (b) => AuthApi().post('/auth-user/kyc/consent', b ?? {}),
  submitFace:          (b) => AuthApi().post('/auth-user/kyc/face', b),
  submitDocument:      (b) => AuthApi().post('/auth-user/kyc/document', b),
  verifyFace:          (b) => AuthApi().post('/auth-user/kyc/face/verify', b),
  webauthnRegOptions:  ()  => AuthApi().get('/auth-user/kyc/webauthn/register/options'),
  webauthnRegVerify:   (b) => AuthApi().post('/auth-user/kyc/webauthn/register/verify', b),
  webauthnAuthOptions: (b) => AuthApi().post('/auth-user/kyc/webauthn/auth/options', b),
  webauthnAuthVerify:  (b) => AuthApi().post('/auth-user/kyc/webauthn/auth/verify', b),
};

// ─── hooks ────────────────────────────────────────────────────────────────────

/**
 * `verifiedHint`: this user was verified last time (see kycHint.js). Then the status shows as verified straight away while the real answer is
 * fetched in the background, and a verified status never goes stale on its own (it only changes on a revocation, which the 403 handler reports).
 */
export function useGetKycStatus({ verifiedHint = false } = {}) {
  return useQuery(KYC_STATUS_KEY, api.getStatus, {
    // A guest has no session: the 401 would reset it and reload the page (found by the 23 Nov 2026 guest-page sweep on /account/kyc).
    enabled: Boolean(localStorage.getItem('jwt_access_token')),
    staleTime: verifiedHint ? Infinity : 5 * 60 * 1000,
    cacheTime: 30 * 60 * 1000,
    placeholderData: verifiedHint ? { data: { kycStatus: 'FULLY_VERIFIED' } } : undefined,
    // Don't hammer the backend on server errors — one retry is enough
    retry: (failureCount, error) => {
      if (error?.response?.status >= 500) return false;
      return failureCount < 1;
    },
    select: (res) => res.data,
  });
}

function useKycMutation(fn) {
  const qc = useQueryClient();
  return useMutation(fn, {
    onSuccess: () => qc.invalidateQueries(KYC_STATUS_KEY),
  });
}

// NDPA-required consent, must succeed before any face/document/WebAuthn
// capture call — auth-service's requireConsent() (kyc.service.ts) hard-403s
// every one of those otherwise. Discovered 2026-09-25: nothing anywhere in
// this app (or civic-mobile) ever called this endpoint, so every real
// submission attempt has been failing with 403 until this fix.
export const useGiveConsent           = () => useKycMutation(api.giveConsent);

// civic-55 CP-2: the "About you" details (date of birth, gender, marital status, children). Saving them is part of
// onboarding; the reviewer checks them against the ID, and approval locks the ones that match.
export const ABOUT_YOU_KEY = ['civic-profile-about'];
export function useAboutYou() {
  return useQuery(ABOUT_YOU_KEY, () => AuthApi().get('/civic-profile/about'), { staleTime: 60 * 1000, select: (res) => res.data });
}
export const CHANGE_REQUESTS_KEY = ['civic-profile-change-requests'];
export function useMyChangeRequests() {
  return useQuery(CHANGE_REQUESTS_KEY, () => AuthApi().get('/civic-profile/change-requests'), { staleTime: 30 * 1000, select: (res) => res.data });
}
export function useCreateChangeRequest() {
  const qc = useQueryClient();
  return useMutation((b) => AuthApi().post('/civic-profile/change-requests', b), {
    onSuccess: () => { qc.invalidateQueries(CHANGE_REQUESTS_KEY); qc.invalidateQueries(ABOUT_YOU_KEY); },
  });
}
export function useSaveAboutYou() {
  const qc = useQueryClient();
  return useMutation((b) => AuthApi().put('/civic-profile/about', b), { onSuccess: () => qc.invalidateQueries(ABOUT_YOU_KEY) });
}

export const useSubmitFace            = () => useKycMutation(api.submitFace);
export const useSubmitDocument        = () => useKycMutation(api.submitDocument);
export const useVerifyWebAuthnReg     = () => useKycMutation(api.webauthnRegVerify);

export const useVerifyFace            = () => useMutation(api.verifyFace);
export const useGetWebAuthnRegOptions = () => useMutation(api.webauthnRegOptions);
export const useGetWebAuthnAuthOptions= () => useMutation(api.webauthnAuthOptions);
export const useVerifyWebAuthnAuth    = () => useMutation(api.webauthnAuthVerify);

// ─── Identity-KYC document upload (relayed through the backend, 2026-09-27) ──
// Identity KYC only; wallet KYC has its own upload below.
// Relays through the same gateway endpoint civic-mobile already uses,
// uploaded server-side as Cloudinary type:"authenticated" (never a
// permanently-public URL) instead of this app's old direct-to-Cloudinary
// unsigned-preset upload. Returns { url, publicId } -- url is not directly
// viewable (signing happens server-side on admin review), publicId is what
// actually gets submitted alongside documentImageUrl.
function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

export async function uploadIdentityDocumentImage(file) {
  const base64 = await fileToBase64(file);
  const res = await AuthApi().post('/auth-user/kyc/document/upload-attachment', { base64 });
  return { url: res.data.url, publicId: res.data.publicId };
}

// ─── Wallet-KYC document upload (reg-062) ───────────────────────────────────
// Private storage through the gateway. Returns the link to submit.
export async function uploadDocumentImage(file) {
  const base64 = await fileToBase64(file);
  const res = await AuthApi().post('/fintech-accounts/user/account/kyc/upload-attachment', { base64 });
  if (!res?.data?.url) throw new Error('Document upload failed. Please try again.');
  return res.data.url;
}

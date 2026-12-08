import { useEffect } from 'react';
import FusePageSimple from '@fuse/core/FusePageSimple';
import FuseSvgIcon from '@fuse/core/FuseSvgIcon';
import { Box, Button, Chip, CircularProgress, Paper, Typography } from '@mui/material';
import { styled } from '@mui/material/styles';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import FingerprintIcon from '@mui/icons-material/Fingerprint';
import ShieldOutlinedIcon from '@mui/icons-material/ShieldOutlined';
import LockOutlinedIcon from '@mui/icons-material/LockOutlined';
import { toast } from 'app/shared-components/toast';
import KycFaceCard from './steps/KycFaceCard';
import KycAboutYouCard from './steps/KycAboutYouCard';
import KycDocumentCard from './steps/KycDocumentCard';
import KycWebAuthnCard from './steps/KycWebAuthnCard';
import { useGiveConsent } from 'app/configs/data/server-calls/auth/userapp/a_kyc/useKycRepo';

const CONSENT_VERSION = '2026-09-25';

// Gates the three capture cards below it — auth-service's requireConsent()
// hard-403s submitFace/submitDocument/webauthn register+verify until this
// endpoint has been called once (see useKycRepo.js's useGiveConsent for the
// full story: this was never called from anywhere, so every real capture
// attempt has been failing). useGiveConsent's onSuccess already invalidates
// the KYC status query, so the parent's kycData prop updates and this gate
// unmounts itself — no local state or callback needed here.
function KycConsentGate() {
	const giveConsent = useGiveConsent();

	async function handleAgree() {
		try {
			await giveConsent.mutateAsync({ consentVersion: CONSENT_VERSION });
		} catch (err) {
			toast.error(err?.response?.data?.message || 'Could not record consent. Please try again.');
		}
	}

	return (
		<Paper
			className="rounded-2xl overflow-hidden"
			sx={{ border: '1px solid', borderColor: 'divider' }}
		>
			<Box
				sx={{
					px: 3,
					py: 2.5,
					display: 'flex',
					alignItems: 'center',
					gap: 2,
					background: 'linear-gradient(135deg, #1d4ed8 0%, #2563eb 100%)'
				}}
			>
				<Box
					sx={{
						width: 44,
						height: 44,
						borderRadius: '12px',
						bgcolor: 'rgba(255,255,255,0.18)',
						display: 'flex',
						alignItems: 'center',
						justifyContent: 'center',
						flexShrink: 0
					}}
				>
					<ShieldOutlinedIcon sx={{ color: '#fff', fontSize: 24 }} />
				</Box>
				<Typography sx={{ color: '#fff', fontWeight: 800, fontSize: 18 }}>
					Biometric &amp; Document Processing Consent
				</Typography>
			</Box>

			<Box sx={{ p: 3, display: 'flex', flexDirection: 'column', gap: 2.5 }}>
				<Typography sx={{ color: '#1f2937', fontSize: 15, lineHeight: 1.7 }}>
					To verify your identity we need to process a face-recognition descriptor, a photo of a
					government-issued ID, and (optionally) a device biometric credential.
				</Typography>

				<Box
					sx={{
						display: 'flex',
						alignItems: 'flex-start',
						gap: 1.5,
						p: 2,
						borderRadius: '12px',
						bgcolor: 'rgba(29,78,216,0.06)',
						border: '1px solid rgba(29,78,216,0.15)'
					}}
				>
					<LockOutlinedIcon sx={{ color: '#1d4ed8', fontSize: 20, mt: 0.2, flexShrink: 0 }} />
					<Typography sx={{ color: '#374151', fontSize: 13.5, lineHeight: 1.7 }}>
						This data is <strong>encrypted at rest</strong>, <strong>never sold</strong>, and used only
						for identity verification and account security. You can request deletion at any time by
						contacting support.
					</Typography>
				</Box>

				<Button
					variant="contained"
					onClick={handleAgree}
					disabled={giveConsent.isLoading}
					sx={{
						alignSelf: 'flex-start',
						px: 3,
						py: 1.2,
						borderRadius: '12px',
						fontWeight: 700,
						textTransform: 'none',
						background: 'linear-gradient(135deg, #1d4ed8 0%, #2563eb 100%)',
						boxShadow: '0 4px 14px rgba(29,78,216,0.35)',
						'&:hover': { background: 'linear-gradient(135deg, #1e40af 0%, #1d4ed8 100%)' }
					}}
				>
					{giveConsent.isLoading ? <CircularProgress size={20} color="inherit" /> : 'I Agree & Continue'}
				</Button>
			</Box>
		</Paper>
	);
}

// Without this, dropping an image file anywhere on the page outside the exact
// bounds of KycDocumentCard's dropzone falls through to the browser's default
// drag-and-drop behavior — navigating the whole tab to display the image as a
// page, wiping every card's in-progress form state. This is a page-wide net,
// not just the dropzone's own onDrop, because the default action fires on
// whatever element the cursor is over at drop time, not just the intended target.
function usePreventStrayFileDrop() {
	useEffect(() => {
		const preventDefault = (e) => e.preventDefault();
		window.addEventListener('dragover', preventDefault);
		window.addEventListener('drop', preventDefault);
		return () => {
			window.removeEventListener('dragover', preventDefault);
			window.removeEventListener('drop', preventDefault);
		};
	}, []);
}

const Root = styled(FusePageSimple)(({ theme }) => ({
	'& .FusePageSimple-header': {
		backgroundColor: theme.palette.background.paper,
		boxShadow: `inset 0 0 0 1px  ${theme.palette.divider}`
	}
}));

const STATUS_COLOR = {
	'Not started': 'default',
	Submitted: 'info',
	Registered: 'success',
	Verified: 'success'
};

function StatusChip({ label }) {
	const colorKey = Object.keys(STATUS_COLOR).find((key) => label.startsWith(key));
	return (
		<Chip
			size="small"
			label={label}
			color={STATUS_COLOR[colorKey] || 'default'}
		/>
	);
}

function DocumentSection({ title, description, status, children }) {
	return (
		<Paper className="rounded-2xl p-24 flex flex-col gap-12">
			<div className="flex items-center justify-between">
				<Typography className="font-semibold">{title}</Typography>
				<StatusChip label={status} />
			</div>
			<Typography color="text.secondary">{description}</Typography>
			{children}
		</Paper>
	);
}

/**
 * Civic Identity Verification (KYC). Renders one independent card per KYC
 * sub-domain (Face, Document, WebAuthn) instead of a locked step-by-step
 * wizard — each is separately viewable/updatable at any time. Mirrors the
 * `KycOverviewPage` redesign already shipped on merchant-web/admin-web.
 *
 * This component is used in three places in this app and its external prop
 * contract is unchanged:
 *  - `KycGuard.jsx` — full-screen gate, renders this with no `onBack` when the
 *    user isn't yet FULLY_VERIFIED.
 *  - `CivicUserGuard.jsx` — "manage mode", renders this with `onBack` so the
 *    user can return to the civic activation screen.
 *  - `KycManagePage.jsx` — the `/account/kyc` route.
 *
 * All functional/API logic — face-api.js capture, Cloudinary document
 * upload, WebAuthn registration, and `useKycRepo.js` — is unchanged and now
 * lives in the card components under `./steps/`; this component only lays
 * them out.
 */
export default function KycWizardPage({ kycData, onBack }) {
	usePreventStrayFileDrop();

	const isVerified = kycData?.kycStatus === 'FULLY_VERIFIED';
	const pendingAdminApproval = kycData?.pendingAdminApproval === true;

	const faceVerified = kycData?.faceVerified === true;
	const documentSubmitted = kycData?.documentSubmitted === true;
	const documentType = kycData?.documentType ?? null;
	const biometricRegistered = kycData?.biometricRegistered === true;
	const enrolledDevices = kycData?.enrolledDevices ?? [];
	const consentGiven = kycData?.consentGiven === true;

	return (
		<Box
			sx={{
				position: 'fixed',
				inset: 0,
				zIndex: 1300,
				bgcolor: 'background.default',
				overflowY: 'auto'
			}}
		>
			<Root
				header={
					<div className="flex flex-1 w-full flex-col py-8 sm:py-16 px-16 md:px-24">
						{onBack && (
							<Button
								onClick={onBack}
								startIcon={<ArrowBackIcon />}
								sx={{ alignSelf: 'flex-start', mb: 1, ml: -1, color: 'text.secondary', textTransform: 'none' }}
							>
								Back to Civic Activation
							</Button>
						)}
						{/* Explicit px, not a Tailwind class or rem value — this app's
						    root font-size is 10px (not the usual 16px), which makes
						    rem-based spacing utilities land at unpredictable real
						    pixel sizes here. A plain px margin sidesteps that
						    entirely and reliably clears the toolbar above it. */}
						<div className="flex items-center gap-12" style={{ marginTop: '56px' }}>
							<Box
								sx={{
									width: 44,
									height: 44,
									borderRadius: '12px',
									bgcolor: 'secondary.main',
									display: 'flex',
									alignItems: 'center',
									justifyContent: 'center',
									flexShrink: 0
								}}
							>
								<FingerprintIcon sx={{ color: '#fff', fontSize: 24 }} />
							</Box>
							<div>
								<Typography className="text-24 md:text-32 font-extrabold tracking-tight">
									Civic Identity Verification
								</Typography>
								<Typography
									variant="caption"
									color="text.secondary"
								>
									AfricanShops · Secure KYC System
								</Typography>
							</div>
						</div>
					</div>
				}
				content={
					<div
						className="w-full mx-auto p-16 md:p-24 flex flex-col gap-16"
						style={{ maxWidth: 640 }}
					>
						{isVerified && (
							<Paper className="rounded-2xl p-24 flex items-center gap-16">
								<FuseSvgIcon
									size={28}
									color="success"
								>
									heroicons-solid:badge-check
								</FuseSvgIcon>
								<div>
									<Typography className="font-semibold">You're verified</Typography>
									<Typography color="text.secondary">
										KYC verification is complete — no restrictions on your account.
									</Typography>
								</div>
							</Paper>
						)}

						{!isVerified && pendingAdminApproval && (
							<Paper className="rounded-2xl p-24 flex items-center gap-16">
								<FuseSvgIcon
									size={28}
									color="info"
								>
									heroicons-outline:information-circle
								</FuseSvgIcon>
								<div>
									<Typography className="font-semibold">Pending admin review</Typography>
									<Typography color="text.secondary">
										You've submitted enough for review — you'll be notified once it's reviewed. You can still
										view or update what you submitted below.
									</Typography>
								</div>
							</Paper>
						)}

						{!isVerified && !consentGiven && <KycConsentGate />}

						{!isVerified && consentGiven && (
							<>
								<DocumentSection
									title="About You"
									description="Your date of birth, gender and household details. Checked against your ID."
									status="Required"
								>
									<KycAboutYouCard />
								</DocumentSection>

								<DocumentSection
									title="Face Recognition"
									description="Live camera capture used to verify your identity against your face."
									status={faceVerified ? 'Verified' : 'Not started'}
								>
									<KycFaceCard faceVerified={faceVerified} />
								</DocumentSection>

								<DocumentSection
									title="Identity Document"
									description="A government-issued ID (NIN, passport, or driver's licence)."
									status={documentSubmitted ? 'Submitted' : 'Not started'}
								>
									<KycDocumentCard
										completed={documentSubmitted}
										documentType={documentType}
									/>
								</DocumentSection>

								<DocumentSection
									title="Biometric Device (WebAuthn)"
									description="Register a fingerprint sensor or Face ID as an additional sign-in factor."
									status={
										biometricRegistered
											? `Registered${enrolledDevices.length > 1 ? ` · ${enrolledDevices.length} devices` : ''}`
											: 'Not started'
									}
								>
									<KycWebAuthnCard enrolledDevices={enrolledDevices} />
								</DocumentSection>
							</>
						)}

						{onBack && (
							<Button
								onClick={onBack}
								variant="contained"
								color="secondary"
								startIcon={<ArrowBackIcon />}
								sx={{ alignSelf: 'flex-start' }}
							>
								Done — Return to Activation
							</Button>
						)}
					</div>
				}
			/>
		</Box>
	);
}

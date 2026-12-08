import { useQuery, useMutation, useQueryClient } from 'react-query';
import { toast } from 'app/shared-components/toast';
import { AuthApi } from 'app/configs/data/client/RepositoryAuthClient';

// v2 pages reuse every already-real hook from the v1 module untouched —
// re-exported here so v2 screens have one import surface.
export {
  usePrograms, useProgramDetail, useTalents,
  useTournaments, useTournamentDetail, useRequestMentorship,
  useEnrollInTournament, useMyTournamentEnrollments,
  usePayAndEnrollInTournament, useTournamentPaymentsReadiness,
  useMyPrograms, useEnrollInProgram, useRegisterForTournament,
} from './useYouthSportsRepo';

// ─── Newly-real endpoints (League/Player-roster/match-stats, shipped to
// `test` 2026-08-15/16 — see league.controller.ts, youthsports-client.
// controller.ts) that the v1 module never wired up. ──────────────────────
const api = {
  getLeagues:       (params) => AuthApi().get('/youth/leagues', { params }),
  getLeagueDetail:  (id)     => AuthApi().get(`/youth/leagues/${id}`),
  getMySchoolPoints: ()      => AuthApi().get('/youth/school-points/me'),
  getPlayers:       (clubMerchantId) => AuthApi().get('/youth/players', { params: { clubMerchantId } }),
  getMatchStats:    (matchId) => AuthApi().get(`/youth/matches/${matchId}/stats`),
  getMerchantPreview: (id) => AuthApi().get(`/auth-merchant/get-merchant/${id}/preview`),
  getMyWatchlist:   () => AuthApi().get('/youth/players/watchlist/mine'),
  watchPlayer:      (playerId) => AuthApi().put(`/youth/players/${playerId}/watch`),
  unwatchPlayer:    (playerId) => AuthApi().delete(`/youth/players/${playerId}/watch`),
  getAuditions:       (params) => AuthApi().get('/youth/auditions', { params }),
  getAuditionDetail:  (id)     => AuthApi().get(`/youth/auditions/${id}`),
  applyToAudition:    (data)   => AuthApi().post('/youth/auditions/apply', data),
  getMyAuditionApplications: () => AuthApi().get('/youth/auditions/applications/mine'),
};

export function useLeagues(filters = {}) {
  return useQuery(
    ['youth-leagues', filters],
    () => api.getLeagues(filters),
    {
      select: (res) => ({ data: { leagues: res.data?.data ?? [], total: res.data?.total ?? 0 } }),
      staleTime: 2 * 60 * 1000,
    }
  );
}

export function useLeagueDetail(leagueId) {
  return useQuery(
    ['youth-league', leagueId],
    () => api.getLeagueDetail(leagueId),
    {
      enabled: Boolean(leagueId),
      select: (res) => ({ data: { league: res.data } }),
      staleTime: 60 * 1000,
    }
  );
}

// clubMerchantId is a real TournamentTeam's managerId, so a team card can
// always resolve a roster this way even without a separate Club entity.
export function usePlayers(clubMerchantId) {
  return useQuery(
    ['youth-players', clubMerchantId],
    () => api.getPlayers(clubMerchantId),
    {
      enabled: Boolean(clubMerchantId),
      select: (res) => ({ data: { players: res.data?.data ?? res.data ?? [] } }),
      staleTime: 60 * 1000,
    }
  );
}

// TournamentTeam.teamName is a generic placeholder assigned at season-start
// snapshot time ("Club e914b9" etc), NOT the club's real registered name —
// the real name lives on the merchant account (`shopname`), keyed by
// TournamentTeam.managerId. Resolve it via the same public, no-auth
// merchant-preview endpoint the marketplace uses for shop pages.
export function useMerchantPreview(merchantId) {
  return useQuery(
    ['merchant-preview', merchantId],
    () => api.getMerchantPreview(merchantId),
    {
      enabled: Boolean(merchantId),
      select: (res) => res.data?.merchant,
      staleTime: 10 * 60 * 1000,
      retry: false,
    }
  );
}

export function useTeamName(managerId, fallback) {
  const { data } = useMerchantPreview(managerId);
  return data?.shopname || fallback || 'TBD';
}

// Fouls/cards only — the schema has never tracked goals/assists per player
// (team-level score only), so screens must not fabricate those fields.
export function useMatchStats(matchId) {
  return useQuery(
    ['youth-match-stats', matchId],
    () => api.getMatchStats(matchId),
    {
      enabled: Boolean(matchId),
      select: (res) => ({ data: res.data }),
      staleTime: 60 * 1000,
    }
  );
}

// Real Talent Hunt / player-profile watchlist (2026-09-03) — previously
// client-only useState with no backend at all. One query drives both "is
// this player on my watchlist" (membership check) and a future dedicated
// "my watchlist" listing, so the two never drift out of sync.
// Public pages call these "my ..." queries too (to show "Enrolled"/"Watching"); a guest has no session, so they must not fire.
const hasSession = () => Boolean(localStorage.getItem('jwt_access_token'));

export function useMyWatchlist() {
  return useQuery(
    ['youth-watchlist-mine'],
    () => api.getMyWatchlist(),
    {
      select: (res) => ({ data: { entries: res.data?.data ?? res.data ?? [] } }),
      staleTime: 30 * 1000,
      enabled: hasSession(),
    }
  );
}

// ── Club auditions — Phase 4 of the club-recruitment pipeline (2026-08-29).
// Citizens browse APPROVED auditions and apply to one; the club then
// reviews the application (see project_youth_sports_clubs_architecture
// memory). Real, already-live backend routes — no mock fallback needed.

export function useAuditions(filters = {}) {
  const { sport, country, state, lga, page = 1, limit = 20 } = filters;
  const params = buildParams({ sport, country, state, lga, page, limit });

  return useQuery(
    ['youth-auditions', filters],
    () => api.getAuditions(params),
    {
      select: (res) => ({ data: { auditions: res.data?.data ?? [], total: res.data?.total ?? 0 } }),
      keepPreviousData: true,
      staleTime: 60 * 1000,
    }
  );
}

export function useIsWatchingPlayer(playerId) {
  const { data, isLoading } = useMyWatchlist();
  const entries = data?.data?.entries ?? [];
  return { isWatching: entries.some((e) => e.playerId === playerId), isLoading };
}

export function useWatchPlayer() {
  const queryClient = useQueryClient();
  return useMutation(
    (playerId) => api.watchPlayer(playerId),
    {
      onSuccess: () => {
        toast.success('Added to watchlist');
        queryClient.invalidateQueries(['youth-watchlist-mine']);
      },
      onError: () => toast.error('Could not update your watchlist. Please try again.'),
    }
  );
}

export function useAuditionDetail(auditionId) {
  return useQuery(
    ['youth-audition', auditionId],
    () => api.getAuditionDetail(auditionId),
    {
      enabled: Boolean(auditionId),
      select: (res) => ({ data: { audition: res.data } }),
      staleTime: 60 * 1000,
    }
  );
}

export function useApplyToAudition() {
  const queryClient = useQueryClient();
  return useMutation(
    (payload) => api.applyToAudition(payload),
    {
      onSuccess: () => {
        toast.success('Application submitted — the club will review it and reach out if you\'re recruited.');
        queryClient.invalidateQueries(['youth-my-audition-applications']);
      },
      onError: (err) => toast.error(err?.response?.data?.message ?? 'Could not submit your application. Please try again.'),
    }
  );
}

export function useUnwatchPlayer() {
  const queryClient = useQueryClient();
  return useMutation(
    (playerId) => api.unwatchPlayer(playerId),
    {
      onSuccess: () => {
        toast.success('Removed from watchlist');
        queryClient.invalidateQueries(['youth-watchlist-mine']);
      },
      onError: () => toast.error('Could not update your watchlist. Please try again.'),
    }
  );
}

export function useMyAuditionApplications() {
  return useQuery(
    ['youth-my-audition-applications'],
    () => api.getMyAuditionApplications(),
    {
      select: (res) => ({ data: { applications: res.data ?? [] } }),
      staleTime: 60 * 1000,
      enabled: hasSession(),
    }
  );
}

function buildParams(obj) {
  return Object.fromEntries(
    Object.entries(obj).filter(([, v]) => v != null && v !== '')
  );
}


/** League points a student has earned in school leagues (civic-67); only fetched for a signed-in citizen. */
export function useMySchoolPoints(enabled = true) {
  return useQuery(['fl-my-school-points'], () => api.getMySchoolPoints(), {
    enabled,
    staleTime: 60 * 1000,
    retry: false,
    select: (res) => res?.data,
  });
}

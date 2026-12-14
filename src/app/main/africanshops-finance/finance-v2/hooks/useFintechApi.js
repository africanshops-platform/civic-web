import { apiErrorMessage } from 'app/utils/apiErrorMessage';
import { useState, useEffect, useCallback, useRef } from 'react';
import { AuthApi } from 'app/configs/data/client/RepositoryAuthClient';

// Backend uses either `payload` or `data` depending on the route
function unwrap(r) {
  return r.data?.payload ?? r.data?.data ?? r.data;
}

// pollMs (reg-244): refetch quietly on a timer while the tab is visible, so money that lands shows without a reload.
function makeHook(fetcher, { pollMs = 0 } = {}) {
  return function useHook(...args) {
    const [data, setData] = useState(null);
    const [isLoading, setIsLoading] = useState(true);
    const [isFetching, setIsFetching] = useState(false);
    const [error, setError] = useState(null);
    // Retail-N (2026-07-13) bugfix: the focus/visibility refetch below (added
    // to fix stale balances) was flipping `isLoading` back to true on every
    // tab-focus, and consuming screens gate a full-page spinner on isLoading
    // (e.g. FinanceShellPage's `if (accountLoading) return <spinner/>`) — so
    // switching back to the tab looked like a full page reload. `isLoading`
    // must only be true before the FIRST fetch ever completes; every fetch
    // after that is a silent background refetch (react-query's isFetching,
    // not isLoading, semantics) — data still updates, nothing unmounts.
    const hasFetchedOnce = useRef(false);

    const fetch = useCallback(async () => {
      try {
        if (!hasFetchedOnce.current) setIsLoading(true);
        setIsFetching(true);
        setError(null);
        const result = await fetcher(...args);
        setData(result);
      } catch (err) {
        setError(apiErrorMessage(err, 'Request failed'));
      } finally {
        setIsLoading(false);
        setIsFetching(false);
        hasFetchedOnce.current = true;
      }
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [args.map(JSON.stringify).join()]);

    useEffect(() => { fetch(); }, [fetch]);

    // react-query's refetchOnWindowFocus equivalent: refetch when the tab/
    // window regains focus (e.g. after checking a balance change from
    // another device/tab), but silently — see the isLoading note above.
    useEffect(() => {
      function onFocus() { fetch(); }
      function onVisibility() { if (document.visibilityState === 'visible') fetch(); }
      window.addEventListener('focus', onFocus);
      document.addEventListener('visibilitychange', onVisibility);
      return () => {
        window.removeEventListener('focus', onFocus);
        document.removeEventListener('visibilitychange', onVisibility);
      };
    }, [fetch]);

    useEffect(() => {
      if (!pollMs) return undefined;
      const id = setInterval(() => { if (document.visibilityState === 'visible') fetch(); }, pollMs);
      return () => clearInterval(id);
    }, [fetch]);

    return { data, isLoading, isFetching, error, refetch: fetch };
  };
}

export const useMyAccount = makeHook(() =>
  AuthApi().get('/fintech-accounts/user/account/my-account').then(r => unwrap(r) ?? null)
);

export const useBalance = makeHook((currency = 'NGN') =>
  AuthApi().get(`/fintech-accounts/user/balance?currency=${currency}`).then(r => unwrap(r))
,
  { pollMs: 10000 }
);

export const useStatement = makeHook((params = {}) => {
  const q = new URLSearchParams(Object.entries(params).filter(([, v]) => v)).toString();
  return AuthApi().get(`/fintech-accounts/user/statement${q ? `?${q}` : ''}`).then(r => unwrap(r));
}, { pollMs: 10000 });

export const useTransactionHistory = makeHook((params = {}) => {
  const q = new URLSearchParams(Object.entries(params).filter(([, v]) => v)).toString();
  return AuthApi().get(`/fintech-accounts/user/transaction/history${q ? `?${q}` : ''}`).then(r => unwrap(r));
}, { pollMs: 10000 });

export const useSavingsBalance = makeHook((accountNumber) =>
  accountNumber
    ? AuthApi().get(`/fintech-accounts/user/account/${accountNumber}/savings/balance`).then(r => unwrap(r))
    : Promise.resolve(null)
);

export const useWallets = makeHook((accountNumber) =>
  accountNumber
    ? AuthApi().get(`/fintech-accounts/user/account/${accountNumber}/wallets`).then(r => unwrap(r))
    : Promise.resolve(null)
);

export const useFxRates = makeHook(() =>
  AuthApi().get('/fintech-accounts/fx/rates').then(r => unwrap(r)?.rates ?? [])
);

export const useKycStatus = makeHook(() =>
  AuthApi().get('/auth-user/kyc/status').then(r => unwrap(r))
);

// Fintech identity KYC (National ID + BVN/NIN + Utility Bill) — gates money
// movement via accounts.kycStatus. Deliberately named useFintechKycStatus
// (not useKycStatus, already taken above) to avoid confusion with the
// separate biometric civic-KYC system (face-api.js + WebAuthn) on auth-user.
export const useFintechKycStatus = makeHook((accountNumber) =>
  accountNumber
    ? AuthApi().get(`/fintech-accounts/user/account/${accountNumber}/kyc/status`).then(r => unwrap(r))
    : Promise.resolve(null)
);


// Wallet beneficiaries with groups (2026-11-06, board F12): accounts saved for wallet-to-wallet transfers.
export const useWalletBeneficiaries = makeHook((accountNumber) =>
  accountNumber
    ? AuthApi().get(`/fintech-accounts/user/account/${accountNumber}/wallet-beneficiaries`).then(r => unwrap(r))
    : Promise.resolve(null)
);

/** Write calls for wallet beneficiaries and their groups. Each returns the server's answer or throws with its message. */
export function useWalletBeneficiaryActions(accountNumber) {
  const base = `/fintech-accounts/user/account/${accountNumber}`;
  const call = useCallback(async (run, fallback) => {
    try {
      return unwrap(await run());
    } catch (err) {
      throw new Error(apiErrorMessage(err, fallback));
    }
  }, []);
  return {
    add: (dto) => call(() => AuthApi().post(`${base}/wallet-beneficiaries`, dto), 'Could not save this account'),
    update: (id, dto) => call(() => AuthApi().put(`${base}/wallet-beneficiaries/${id}`, dto), 'Could not update this account'),
    remove: (id) => call(() => AuthApi().delete(`${base}/wallet-beneficiaries/${id}`), 'Could not remove this account'),
    createGroup: (name) => call(() => AuthApi().post(`${base}/wallet-beneficiary-groups`, { name }), 'Could not create the group'),
    renameGroup: (id, name) => call(() => AuthApi().put(`${base}/wallet-beneficiary-groups/${id}`, { name }), 'Could not rename the group'),
    deleteGroup: (id) => call(() => AuthApi().delete(`${base}/wallet-beneficiary-groups/${id}`), 'Could not delete the group'),
  };
}

// Savings plans (2026-11-06): the fixed-term deposits the server already offers (3, 6, 9 and 12 months) and every plan's rate.
export const useAllHighYieldRates = makeHook(() =>
  AuthApi().get('/fintech-accounts/high-yield/rates').then(r => unwrap(r))
);

export const useFixedDeposits = makeHook((accountNumber) =>
  accountNumber
    ? AuthApi().get(`/fintech-accounts/user/account/${accountNumber}/fixed-deposit/list`).then(r => unwrap(r))
    : Promise.resolve(null)
);

/** Open and withdraw calls for fixed deposits. Each returns the server's answer or throws with its message. */
export function useFixedDepositActions(accountNumber) {
  const base = `/fintech-accounts/user/account/${accountNumber}/fixed-deposit`;
  const call = useCallback(async (run, fallback) => {
    try {
      return unwrap(await run());
    } catch (err) {
      throw new Error(apiErrorMessage(err, fallback));
    }
  }, []);
  return {
    open: (productKey, amountKobo, transactionPin) => call(() => AuthApi().post(`${base}/open`, { productKey, amountKobo, transactionPin }), 'Could not open this plan'),
    withdraw: (fixedDepositId, transactionPin) => call(() => AuthApi().post(`${base}/withdraw`, { fixedDepositId, transactionPin }), 'Could not withdraw this plan'),
  };
}

export const useBeneficiaries = makeHook((accountNumber) =>
  accountNumber
    ? AuthApi().get(`/fintech-accounts/user/beneficiary/list/${accountNumber}`).then(r => unwrap(r) ?? [])
    : Promise.resolve([])
);

// Public, unauthenticated Paystack passthrough routes (no guard on the gateway) —
// same ones already used by the shop-dashboard's LinkBankAccountDialog.
//
// DEV-ONLY (remove before shipping): Paystack's live test-mode key allows only
// 3 real bank-account resolves/day. bank_code 001 + account 0000000000 is
export const useBanksList = makeHook(() =>
  AuthApi().get('/fintech-accounts/paystack-api/banks/list?country=nigeria&perPage=100').then(r => unwrap(r) ?? [])
);

// ── Mutations ──────────────────────────────────────────────────────────────

export function useCreateFintechAccount() {
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(null);

  const mutate = useCallback(async (payload) => {
    setIsLoading(true);
    setError(null);
    try {
      const res = await AuthApi().post('/fintech-accounts/user/account/create', payload);
      return unwrap(res);
    } catch (err) {
      const msg = apiErrorMessage(err, 'Account creation failed');
      setError(msg);
      throw new Error(msg);
    } finally {
      setIsLoading(false);
    }
  }, []);

  return { mutate, isLoading, error };
}

export function useTransfer() {
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(null);

  const mutate = useCallback(async (payload) => {
    setIsLoading(true);
    setError(null);
    try {
      const res = await AuthApi().post('/fintech-accounts/user/transaction/transfer', payload);
      return unwrap(res);
    } catch (err) {
      const msg = apiErrorMessage(err, 'Transfer failed');
      setError(msg);
      throw new Error(msg);
    } finally {
      setIsLoading(false);
    }
  }, []);

  return { mutate, isLoading, error };
}

export function useResolveAccountNumber() {
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(null);

  const mutate = useCallback(async ({ accountNumber, bankCode }) => {
    setIsLoading(true);
    setError(null);
    try {
      const res = await AuthApi().post('/fintech-accounts/paystack-api/verify-account-number', {
        account_number: accountNumber,
        bank_code: bankCode,
      });
      return unwrap(res);
    } catch (err) {
      const msg = apiErrorMessage(err, 'Could not resolve account. Check the number and bank.');
      setError(msg);
      throw new Error(msg);
    } finally {
      setIsLoading(false);
    }
  }, []);

  return { mutate, isLoading, error };
}

/**
 * Retail-N (2026-07-13): resolves an internal (platform) account number to
 * its holder's name before a transfer is confirmed — no money movement.
 * Callers should debounce and only invoke once a full account number is typed.
 */
export function useResolveInternalAccount() {
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(null);

  const mutate = useCallback(async (accountNumber) => {
    setIsLoading(true);
    setError(null);
    try {
      const res = await AuthApi().get(`/fintech-accounts/user/account/resolve/${accountNumber}`);
      return unwrap(res);
    } catch (err) {
      const msg = apiErrorMessage(err, 'Account not found');
      setError(msg);
      throw new Error(msg);
    } finally {
      setIsLoading(false);
    }
  }, []);

  return { mutate, isLoading, error };
}

export function useAddBeneficiary() {
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(null);

  const mutate = useCallback(async (payload) => {
    setIsLoading(true);
    setError(null);
    try {
      const res = await AuthApi().post('/fintech-accounts/user/beneficiary/add', payload);
      return unwrap(res);
    } catch (err) {
      const msg = apiErrorMessage(err, 'Could not add beneficiary');
      setError(msg);
      throw new Error(msg);
    } finally {
      setIsLoading(false);
    }
  }, []);

  return { mutate, isLoading, error };
}

export function useDeleteBeneficiary() {
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(null);

  const mutate = useCallback(async (beneficiaryId, accountNumber) => {
    setIsLoading(true);
    setError(null);
    try {
      const res = await AuthApi().delete(`/fintech-accounts/user/beneficiary/${beneficiaryId}/delete?accountNumber=${accountNumber}`);
      return unwrap(res);
    } catch (err) {
      const msg = apiErrorMessage(err, 'Could not remove beneficiary');
      setError(msg);
      throw new Error(msg);
    } finally {
      setIsLoading(false);
    }
  }, []);

  return { mutate, isLoading, error };
}

export function useRequestPinReset() {
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(null);

  const mutate = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const res = await AuthApi().post('/fintech-accounts/user/account/pin/forgot/initiate');
      return unwrap(res);
    } catch (err) {
      const msg = apiErrorMessage(err, 'Could not send reset code');
      setError(msg);
      throw new Error(msg);
    } finally {
      setIsLoading(false);
    }
  }, []);

  return { mutate, isLoading, error };
}

export function useConfirmPinReset() {
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(null);

  const mutate = useCallback(async (payload) => {
    setIsLoading(true);
    setError(null);
    try {
      const res = await AuthApi().post('/fintech-accounts/user/account/pin/forgot/confirm', payload);
      return unwrap(res);
    } catch (err) {
      const status = err?.response?.status;
      let msg = apiErrorMessage(err, 'Could not reset PIN');
      if (status === 410) msg = 'Code expired. Please start again.';
      if (status === 429) msg = 'Too many attempts. Please start again.';
      setError(msg);
      throw Object.assign(new Error(msg), { status });
    } finally {
      setIsLoading(false);
    }
  }, []);

  return { mutate, isLoading, error };
}

// Retail-7 (2026-07-12): change PIN (knows current PIN) + self-service transfer limits
export function useChangePin() {
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(null);

  const mutate = useCallback(async (accountNumber, payload) => {
    setIsLoading(true);
    setError(null);
    try {
      const res = await AuthApi().put(`/fintech-accounts/user/account/${accountNumber}/change-pin`, payload);
      return unwrap(res);
    } catch (err) {
      const msg = apiErrorMessage(err, 'Could not change PIN');
      setError(msg);
      throw new Error(msg);
    } finally {
      setIsLoading(false);
    }
  }, []);

  return { mutate, isLoading, error };
}

export const useTransferLimits = makeHook((accountNumber) =>
  accountNumber
    ? AuthApi().get(`/fintech-accounts/user/account/${accountNumber}/transfer-limits`).then(r => unwrap(r))
    : Promise.resolve(null)
);

export function useSetTransferLimits() {
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(null);

  const mutate = useCallback(async (accountNumber, payload) => {
    setIsLoading(true);
    setError(null);
    try {
      const res = await AuthApi().put(`/fintech-accounts/user/account/${accountNumber}/transfer-limits`, payload);
      return unwrap(res);
    } catch (err) {
      const msg = apiErrorMessage(err, 'Could not update transfer limits');
      setError(msg);
      throw new Error(msg);
    } finally {
      setIsLoading(false);
    }
  }, []);

  return { mutate, isLoading, error };
}

// Step two of a limit raise: the emailed code starts the 24h wait.
export function useConfirmTransferLimitIncrease() {
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(null);

  const mutate = useCallback(async (accountNumber, otp) => {
    setIsLoading(true);
    setError(null);
    try {
      const res = await AuthApi().post(`/fintech-accounts/user/account/${accountNumber}/transfer-limits/confirm`, { otp });
      return unwrap(res);
    } catch (err) {
      const msg = apiErrorMessage(err, 'Could not confirm the code');
      setError(msg);
      throw new Error(msg);
    } finally {
      setIsLoading(false);
    }
  }, []);

  return { mutate, isLoading, error };
}

// Board F18: a card top-up starts with a server-made intent (reference + quote). The error keeps the response so the screen can tell an
// older backend (404, no such route) from a refusal (switch off, rate limit) and show the gateway's own sentence.
export function useCreateFundingIntent() {
  const [isLoading, setIsLoading] = useState(false);

  const mutate = useCallback(async (accountNumber, amountKobo) => {
    setIsLoading(true);
    try {
      const res = await AuthApi().post(`/fintech-accounts/user/account/${accountNumber}/fund/intent`, { amountKobo });
      return unwrap(res);
    } finally {
      setIsLoading(false);
    }
  }, []);

  return { mutate, isLoading };
}

// What a top-up costs on one channel, from the server's fee policies. Waits for the typing to settle, and does nothing for an amount the
// server would refuse.
export function useFeeQuote(operation, amountKobo) {
  const [state, setState] = useState({ data: null, isFetching: false, error: null });
  const valid = Number.isInteger(amountKobo) && amountKobo >= 10000 && amountKobo <= 1000000000;

  useEffect(() => {
    if (!valid) {
      setState({ data: null, isFetching: false, error: null });
      return undefined;
    }
    let alive = true;
    setState((cur) => ({ ...cur, isFetching: true, error: null }));
    const timer = setTimeout(async () => {
      try {
        const res = await AuthApi().post('/fintech-accounts/user/fees/quote', { operation, amountKobo });
        if (alive) setState({ data: unwrap(res), isFetching: false, error: null });
      } catch (err) {
        if (alive) setState({ data: null, isFetching: false, error: err });
      }
    }, 400);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [operation, amountKobo, valid]);

  return state;
}

// Board F18 phase 4: what a bank payout costs, from the server (one Transaction fee, the stamp duty on its own line, the total taken and whether an
// emailed code will be needed). A quote only: it moves nothing. Waits for the typing to settle, ignores an amount the server would refuse.
export function usePayoutQuote(kind, amountKobo) {
  const [state, setState] = useState({ data: null, isFetching: false, error: null });
  const valid = Number.isInteger(amountKobo) && amountKobo >= 10000 && amountKobo <= 1000000000;

  useEffect(() => {
    if (!valid) {
      setState({ data: null, isFetching: false, error: null });
      return undefined;
    }
    let alive = true;
    setState((cur) => ({ ...cur, isFetching: true, error: null }));
    const timer = setTimeout(async () => {
      try {
        const res = await AuthApi().post('/fintech-accounts/user/payout/quote', { kind, amountKobo });
        if (alive) setState({ data: unwrap(res), isFetching: false, error: null });
      } catch (err) {
        if (alive) setState({ data: null, isFetching: false, error: err });
      }
    }, 400);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [kind, amountKobo, valid]);

  return state;
}

// Retail-8 (2026-07-12): fund default wallet via card checkout (react-paystack
// inline popup, same component already used on bookings/marketplace/foodmart)
export function useVerifyWalletFunding() {
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(null);

  const mutate = useCallback(async (accountNumber, reference) => {
    setIsLoading(true);
    setError(null);
    try {
      const res = await AuthApi().post(`/fintech-accounts/user/account/${accountNumber}/fund/verify`, { reference });
      return unwrap(res);
    } catch (err) {
      const msg = apiErrorMessage(err, 'Could not confirm payment');
      setError(msg);
      throw new Error(msg);
    } finally {
      setIsLoading(false);
    }
  }, []);

  return { mutate, isLoading, error };
}

export function useProvisionMyDva() {
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(null);

  const mutate = useCallback(async (accountNumber) => {
    setIsLoading(true);
    setError(null);
    try {
      const res = await AuthApi().post(`/fintech-accounts/user/account/${accountNumber}/provision-dva`);
      return unwrap(res);
    } catch (err) {
      const msg = apiErrorMessage(err, 'Could not set up receive-money account');
      setError(msg);
      throw new Error(msg);
    } finally {
      setIsLoading(false);
    }
  }, []);

  return { mutate, isLoading, error };
}

export function useWithdrawalInitiate() {
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(null);

  const mutate = useCallback(async (payload) => {
    setIsLoading(true);
    setError(null);
    try {
      const res = await AuthApi().post('/fintech-accounts/user/withdrawal/initiate', payload);
      return unwrap(res);
    } catch (err) {
      const msg = apiErrorMessage(err, 'Withdrawal initiation failed');
      setError(msg);
      throw new Error(msg);
    } finally {
      setIsLoading(false);
    }
  }, []);

  return { mutate, isLoading, error };
}

export function useWithdrawalConfirm() {
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(null);

  const mutate = useCallback(async (payload) => {
    setIsLoading(true);
    setError(null);
    try {
      const res = await AuthApi().post('/fintech-accounts/user/withdrawal/confirm', payload);
      return unwrap(res);
    } catch (err) {
      const status = err?.response?.status;
      let msg = apiErrorMessage(err, 'Confirmation failed');
      if (status === 410) msg = 'OTP expired. Please start a new withdrawal.';
      if (status === 429) msg = 'Too many attempts. Withdrawal cancelled.';
      setError(msg);
      throw Object.assign(new Error(msg), { status });
    } finally {
      setIsLoading(false);
    }
  }, []);

  return { mutate, isLoading, error };
}

export function useExternalTransferInitiate() {
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(null);

  const mutate = useCallback(async (payload) => {
    setIsLoading(true);
    setError(null);
    try {
      const res = await AuthApi().post('/fintech-accounts/user/transfer/external/initiate', payload);
      return unwrap(res);
    } catch (err) {
      const msg = apiErrorMessage(err, 'Transfer initiation failed');
      setError(msg);
      throw new Error(msg);
    } finally {
      setIsLoading(false);
    }
  }, []);

  return { mutate, isLoading, error };
}

export function useExternalTransferConfirm() {
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(null);

  const mutate = useCallback(async (payload) => {
    setIsLoading(true);
    setError(null);
    try {
      const res = await AuthApi().post('/fintech-accounts/user/transfer/external/confirm', payload);
      return unwrap(res);
    } catch (err) {
      const status = err?.response?.status;
      let msg = apiErrorMessage(err, 'Confirmation failed');
      if (status === 410) msg = 'OTP expired. Please start a new transfer.';
      if (status === 429) msg = 'Too many attempts. Transfer cancelled.';
      setError(msg);
      throw Object.assign(new Error(msg), { status });
    } finally {
      setIsLoading(false);
    }
  }, []);

  return { mutate, isLoading, error };
}

export function useOpenSavings() {
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(null);

  const mutate = useCallback(async (accountNumber) => {
    setIsLoading(true);
    setError(null);
    try {
      const res = await AuthApi().post(`/fintech-accounts/user/account/${accountNumber}/savings/open`);
      return unwrap(res);
    } catch (err) {
      const msg = apiErrorMessage(err, 'Failed to open savings account');
      setError(msg);
      throw new Error(msg);
    } finally {
      setIsLoading(false);
    }
  }, []);

  return { mutate, isLoading, error };
}

// Retail-6 (2026-07-12): High-Yield vault fund/withdraw + rate
export function useFundHighYield() {
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(null);

  const mutate = useCallback(async (accountNumber, amountKobo, transactionPin) => {
    setIsLoading(true);
    setError(null);
    try {
      const res = await AuthApi().post(`/fintech-accounts/user/account/${accountNumber}/high-yield/fund`, { amountKobo, transactionPin });
      return unwrap(res);
    } catch (err) {
      const msg = apiErrorMessage(err, 'Failed to fund High-Yield savings');
      setError(msg);
      throw new Error(msg);
    } finally {
      setIsLoading(false);
    }
  }, []);

  return { mutate, isLoading, error };
}

export function useWithdrawHighYield() {
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(null);

  const mutate = useCallback(async (accountNumber, amountKobo, transactionPin) => {
    setIsLoading(true);
    setError(null);
    try {
      const res = await AuthApi().post(`/fintech-accounts/user/account/${accountNumber}/high-yield/withdraw`, { amountKobo, transactionPin });
      return unwrap(res);
    } catch (err) {
      const msg = apiErrorMessage(err, 'Failed to withdraw from High-Yield savings');
      setError(msg);
      throw new Error(msg);
    } finally {
      setIsLoading(false);
    }
  }, []);

  return { mutate, isLoading, error };
}

export const useHighYieldRate = makeHook(() =>
  AuthApi().get('/fintech-accounts/high-yield/rate').then(r => unwrap(r))
);

export function useOpenWallet() {
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(null);

  const mutate = useCallback(async (accountNumber, currency) => {
    setIsLoading(true);
    setError(null);
    try {
      const res = await AuthApi().post(`/fintech-accounts/user/account/${accountNumber}/wallets/open`, { currency });
      return unwrap(res);
    } catch (err) {
      const msg = apiErrorMessage(err, 'Failed to open wallet');
      setError(msg);
      throw new Error(msg);
    } finally {
      setIsLoading(false);
    }
  }, []);

  return { mutate, isLoading, error };
}

export function useCrossCurrencyTransfer() {
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(null);

  const mutate = useCallback(async (payload) => {
    setIsLoading(true);
    setError(null);
    try {
      const res = await AuthApi().post('/fintech-accounts/user/transaction/cross-currency-transfer', payload);
      return unwrap(res);
    } catch (err) {
      const msg = apiErrorMessage(err, 'Transfer failed');
      setError(msg);
      throw new Error(msg);
    } finally {
      setIsLoading(false);
    }
  }, []);

  return { mutate, isLoading, error };
}

export function useSubmitNationalId() {
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(null);

  const mutate = useCallback(async ({ accountNumber, nationalIdNumber, nationalIdImageUrl }) => {
    setIsLoading(true);
    setError(null);
    try {
      const res = await AuthApi().post(`/fintech-accounts/user/account/${accountNumber}/kyc/national-id`, {
        nationalIdNumber,
        nationalIdImageUrl,
      });
      return unwrap(res);
    } catch (err) {
      const msg = apiErrorMessage(err, 'Could not submit National ID');
      setError(msg);
      throw new Error(msg);
    } finally {
      setIsLoading(false);
    }
  }, []);

  return { mutate, isLoading, error };
}

export function useSubmitIdentity() {
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(null);

  const mutate = useCallback(async ({ accountNumber, identityType, identityNumber }) => {
    setIsLoading(true);
    setError(null);
    try {
      const res = await AuthApi().post(`/fintech-accounts/user/account/${accountNumber}/kyc/identity`, {
        identityType,
        identityNumber,
      });
      return unwrap(res);
    } catch (err) {
      const msg = apiErrorMessage(err, 'Could not verify BVN/NIN');
      setError(msg);
      throw new Error(msg);
    } finally {
      setIsLoading(false);
    }
  }, []);

  return { mutate, isLoading, error };
}

export function useSubmitUtilityBill() {
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(null);

  const mutate = useCallback(async ({ accountNumber, utilityBillImageUrl }) => {
    setIsLoading(true);
    setError(null);
    try {
      const res = await AuthApi().post(`/fintech-accounts/user/account/${accountNumber}/kyc/utility-bill`, {
        utilityBillImageUrl,
      });
      return unwrap(res);
    } catch (err) {
      const msg = apiErrorMessage(err, 'Could not submit utility bill');
      setError(msg);
      throw new Error(msg);
    } finally {
      setIsLoading(false);
    }
  }, []);

  return { mutate, isLoading, error };
}

// Dynamic currency registry (2026-11-06, board F13): the currencies, their look and what can be done with each come from
// the server. CURRENCIES and CURRENCY_SYMBOLS below stay as the fallback for screens that have not moved over yet.
export const useCurrencies = makeHook(() =>
  AuthApi().get('/fintech-accounts/user/currencies').then(r => unwrap(r)?.currencies ?? [])
);

export const CURRENCIES = ['NGN', 'GHS', 'KES', 'ZAR', 'UGX', 'TZS', 'XOF', 'XAF', 'EGP', 'MAD'];

export const CURRENCY_SYMBOLS = {
  NGN: '₦', GHS: '₵', KES: 'KSh', ZAR: 'R',
  UGX: 'USh', TZS: 'TSh', XOF: 'CFA', XAF: 'FCFA',
  EGP: 'E£', MAD: 'MAD',
};

export function formatKobo(kobo, currency = 'NGN') {
  if (kobo == null) return '—';
  const amount = parseFloat(kobo) / 100;
  return `${CURRENCY_SYMBOLS[currency] ?? currency} ${amount.toLocaleString('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function formatNaira(naira, currency = 'NGN') {
  if (naira == null) return '—';
  const amount = parseFloat(naira);
  return `${CURRENCY_SYMBOLS[currency] ?? currency} ${amount.toLocaleString('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { subscriptionsService } from "@/services/subscriptions.service";
import { profileService } from "@/services/profile.service";
import { useAuthStore } from "@/store/authStore";

/**
 * GET /subscription-plans needs a signed-in user (a guest would 401 into the
 * logout path, as /subscriptions/me does), so Home passes `enabled: false`
 * for a guest.
 */
export function useSubscriptionPlans(options: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: ["subscription", "plans"],
    queryFn: ({ signal }) => subscriptionsService.getPlans({ signal }),
    enabled: options.enabled ?? true,
  });
}

export function useSubscriptionStatus(options: { enabled?: boolean } = {}) {
  const userId = useAuthStore((state) => state.user?.id);
  return useQuery({
    queryKey: ["subscription", "me", userId],
    queryFn: ({ signal }) => subscriptionsService.getStatus({ signal }),
    // Same option shape as useMovies/useBooksList. The Media tab asks from a
    // root screen a GUEST can see, and this endpoint 401s a guest — which
    // forces the logout path and empties the whole query cache (see useAuth's
    // subscribeToUnauthorized), taking the movie list with it. A guest is
    // simply not subscribed; there is nothing to ask.
    enabled: options.enabled ?? true,
    // The most-mounted account query in the app — MovieDetails, SeriesDetails
    // and ProfileOverview all ask, and the first two are pushed over and over
    // while browsing. Only `useSubscribe` below can change the answer, and it
    // invalidates ["subscription"] on success (the only invalidation of that
    // prefix anywhere), so a cached copy can never go quietly wrong.
    staleTime: 5 * 60_000,
  });
}

export function useSubscribe() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ planId, expectedExpiryMs }: { planId: string; expectedExpiryMs: number }) =>
      subscriptionsService.subscribe(planId, expectedExpiryMs),
    /**
     * Refresh account data and any cached stream entitlement after a purchase.
     *
     * The catalogue did NOT: no Movie, Series or SeriesListItem carries a
     * per-user field, and the lock is `hasAccess(accessType, isSubscribed)`
     * computed on the device — so invalidating ["movie"] and ["series"] here
     * re-downloaded byte-identical JSON (a 100-row series page among it) in a
     * burst, at the exact moment the user is waiting for the Subscribe screen.
     *
     * The stored user DID: this purchase moved both `balance` and `totalSpent`
     * (the server aggregates PURCHASE + SUBSCRIPTION transactions into it), and
     * the auth store has no other way to learn that — it is filled once at boot
     * — so the profile's "Total spent" stayed a cold-start snapshot for the
     * rest of the session while the balance beside it visibly dropped. A failed
     * refresh must not fail a subscription that already succeeded.
     */
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["subscription"] });
      queryClient.invalidateQueries({ queryKey: ["stream"] });
      queryClient.invalidateQueries({ queryKey: ["wallet"] });
      profileService.getProfile().then(useAuthStore.getState().setUser).catch(() => {});
    },
  });
}

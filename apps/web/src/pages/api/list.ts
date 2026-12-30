import {
  blockUser,
  createList,
  deleteList,
  deleteListShare,
  fetchProfile,
  removeLocationFromList,
  renameList,
  reorderListItems,
  reportList,
  setListLiked,
  setListSaved,
  setListVisibility,
  shareList,
  stopSharingList,
} from '@locastar/shared';
import type { APIRoute } from 'astro';

import { localePath } from '../../i18n/ui';
import { currentUser } from '../../lib/auth';
import { isUuid } from '../../lib/ids';
import { safePath } from '../../lib/redirects';

export const prerender = false;

/*
 * Creating a list from the account area, and managing one from its own page:
 * rename, public or private, take a place out, delete it. The same actions the
 * app has on its list screen.
 *
 * Plain form posts that redirect back, like api/save.ts. RLS decides every
 * write — only the owner may update a list or touch its items — but delete is
 * checked here as well, because moderators may delete any list under RLS, and
 * a page button meant for "my list" must not become a way to delete somebody
 * else's by posting a different id.
 */
export const POST: APIRoute = async ({ request, cookies, redirect }) => {
  const { user, supabase } = await currentUser(cookies, request.headers);

  const form = await request.formData();
  const action = String(form.get('action') ?? 'create');
  // Same reasoning as api/save.ts: the submitting page carries the locale.
  const back = safePath(String(form.get('back') ?? '/'));
  const lang = back === '/sv' || back.startsWith('/sv/') ? 'sv' : 'en';
  const account = localePath('/account', lang);

  if (!user) return redirect(`${localePath('/auth/sign-in', lang)}?next=${encodeURIComponent(back)}`);

  if (action === 'create') {
    const name = String(form.get('name') ?? '').trim();
    const isPublic = String(form.get('isPublic') ?? '') === '1';

    if (!name) return redirect(`${account}?show=lists&listError=name`);

    try {
      /*
       * No description. The app never asked for one, and nothing in either
       * product can edit or clear one once written. On 2026-11-27 that left a
       * public list captioned "Test place 2" until it was cleared by hand.
       * A list page without one gets an automatic summary instead.
       */
      await createList(supabase, user.id, name, null, isPublic);
    } catch (error) {
      console.error('Failed to create list', error);
      return redirect(`${account}?show=lists&listError=1`);
    }

    return redirect(`${account}?show=lists&created=1`);
  }

  const listId = String(form.get('listId') ?? '');
  if (!isUuid(listId)) return new Response('Unknown list', { status: 400 });

  /*
   * What anyone signed in may do to a list they can see (website mockup:
   * List): like it, save it, report it, block the person who made it. RLS
   * decides each one — a private list cannot be liked by a stranger because
   * they cannot see it.
   */
  try {
    if (action === 'like' || action === 'save') {
      const on = String(form.get('on') ?? '') === '1';
      if (action === 'like') await setListLiked(supabase, listId, user.id, on);
      else await setListSaved(supabase, listId, user.id, on);
      return redirect(back);
    }

    if (action === 'report') {
      const reason = String(form.get('reason') ?? '');
      const details = String(form.get('details') ?? '').trim();
      // The app's three (redesign/report-sheet.tsx), stored in English.
      if (!['Wrong information', 'Inappropriate content', 'Other'].includes(reason)) {
        return redirect(`${back}?listError=reason#report`);
      }
      if (reason === 'Other' && !details) return redirect(`${back}?listError=details#report`);
      await reportList(supabase, { listId, reporterId: user.id, reason, details: details || null });
      return redirect(`${back}?listDone=reported`);
    }

    if (action === 'block') {
      const ownerId = String(form.get('ownerId') ?? '');
      if (!isUuid(ownerId) || ownerId === user.id) return new Response('Unknown person', { status: 400 });
      await blockUser(supabase, user.id, ownerId);
      // Their lists are hidden from now on, this one included.
      return redirect(`${localePath('/community', lang)}?blocked=1`);
    }

    /*
     * Admins may delete anybody's list from its page ("Only for admins" in
     * the mockup's ⋯ menu). Asked of the profile rather than trusted from the
     * page; RLS lets moderators delete any list, so this is the stricter of
     * the two.
     */
    if (action === 'admin-delete') {
      const profile = await fetchProfile(supabase, user.id).catch(() => null);
      if (profile?.role !== 'admin') return new Response(null, { status: 403 });
      await deleteList(supabase, listId);
      return redirect(`${localePath('/community', lang)}?deleted=1`);
    }
  } catch (error) {
    console.error('List action failed', action, error);
    return redirect(`${back}?listError=1`);
  }

  // Is this list the caller's own? Asked rather than assumed for every
  // management action, so the answer is the same "no" whatever RLS would
  // have allowed a moderator.
  const { data: owned, error: ownError } = await supabase
    .from('lists')
    .select('id')
    .eq('id', listId)
    .eq('user_id', user.id)
    .maybeSingle();
  if (ownError) {
    console.error('Could not check list ownership', ownError);
    return redirect(`${back}?listError=1`);
  }
  if (!owned) return new Response(null, { status: 403 });

  try {
    if (action === 'rename') {
      const name = String(form.get('name') ?? '').trim();
      if (!name) return redirect(`${back}?listError=name`);
      await renameList(supabase, listId, name);
      return redirect(`${back}?listDone=renamed`);
    }

    if (action === 'visibility') {
      const isPublic = String(form.get('isPublic') ?? '') === '1';
      await setListVisibility(supabase, listId, isPublic);
      return redirect(`${back}?listDone=${isPublic ? 'public' : 'private'}`);
    }

    if (action === 'remove-item') {
      const locationId = String(form.get('locationId') ?? '');
      if (!isUuid(locationId)) return new Response('Unknown place', { status: 400 });
      await removeLocationFromList(supabase, listId, locationId);
      return redirect(`${back}?listDone=removed`);
    }

    /*
     * Edit, then Done (website mockup: ListEdit): name, public or private, the
     * order and any places taken out, in one go. Only what changed is written,
     * so pressing Done without changing anything writes nothing.
     */
    if (action === 'edit') {
      const name = String(form.get('name') ?? '').trim();
      if (!name) return redirect(`${back}?edit=1&listError=name`);
      if (name !== String(form.get('oldName') ?? '')) await renameList(supabase, listId, name);

      const isPublic = String(form.get('isPublic') ?? '') === '1';
      if (isPublic !== (String(form.get('wasPublic') ?? '') === '1')) await setListVisibility(supabase, listId, isPublic);

      const removed = new Set(form.getAll('remove').map(String).filter(isUuid));
      for (const locationId of removed) await removeLocationFromList(supabase, listId, locationId);

      // The places in their new order: each row carries its id and the number
      // written beside it; ties keep the order they were in.
      const order = form
        .getAll('item')
        .map(String)
        .filter((locationId) => isUuid(locationId) && !removed.has(locationId))
        .map((locationId, index) => ({ locationId, index, n: Number(form.get(`n-${locationId}`)) || index + 1 }))
        .sort((a, b) => a.n - b.n || a.index - b.index)
        .map((row) => row.locationId);
      const before = form.getAll('item').map(String).filter((locationId) => !removed.has(locationId));
      if (order.join() !== before.join()) await reorderListItems(supabase, listId, order);

      return redirect(`${back}?listDone=saved`);
    }

    if (action === 'share') {
      const recipientId = String(form.get('recipientId') ?? '');
      if (!isUuid(recipientId) || recipientId === user.id) return new Response('Unknown person', { status: 400 });
      await shareList(supabase, listId, user.id, recipientId);
      return redirect(`${back}?listDone=shared#share`);
    }

    if (action === 'unshare') {
      const shareId = String(form.get('shareId') ?? '');
      if (!isUuid(shareId)) return new Response('Unknown share', { status: 400 });
      await deleteListShare(supabase, shareId);
      return redirect(`${back}?listDone=unshared#with`);
    }

    if (action === 'unshare-all') {
      await stopSharingList(supabase, listId, user.id);
      return redirect(`${back}?listDone=unshared`);
    }

    if (action === 'delete') {
      await deleteList(supabase, listId);
      // The list's own page no longer exists, so go to where lists are kept.
      return redirect(`${account}?show=lists&deleted=1`);
    }
  } catch (error) {
    console.error('List action failed', action, error);
    return redirect(`${back}?listError=1`);
  }

  return new Response('Unknown action', { status: 400 });
};

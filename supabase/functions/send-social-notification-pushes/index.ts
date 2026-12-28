// Sends the push half of the notification types that only ever got the
// in-app half: friend requests, friend acceptances, location shares, list
// shares and role grants. claim_pending_notification_pushes() decides who is
// eligible and marks the row so a re-run cannot send it twice; this function
// only carries the result to Expo.
//
// Deliberately the same shape as send-activity-reminders — batch to Expo,
// count tickets not HTTP status — but text is built per `type` here instead
// of per `kind`, matching the five things notifications.tsx already renders.
//
// Scheduled every two minutes rather than once a day: a reminder about
// tomorrow can wait for a daily sweep, a friend request should not.

const EXPO_PUSH_ENDPOINT = 'https://exp.host/--/api/v2/push/send';
const BATCH_SIZE = 100;

type Claim = {
  push_token: string;
  platform: string;
  type:
    | 'friend_request'
    | 'friend_accepted'
    | 'share'
    | 'list_share'
    | 'role_granted'
    | 'role_invite'
    | 'cohost_invite'
    // The redesign's kinds (0192-0194). claim_pending_notification_pushes only
    // hands these out once the 'redesign' flag is on (0199).
    | 'event_cancelled'
    | 'event_changed'
    | 'event_handed_over'
    | 'list_lost'
    | 'report_fixed'
    // 0205, behind the 'report_upheld_notice' flag.
    | 'report_upheld'
    | 'claim_answered'
    | 'appeal_answered'
    | 'ban_suggestion_answered';
  payload: Record<string, unknown>;
  locale: string;
};

/*
 * Mirrors the wording in apps/mobile/src/locales/{en,sv}.json under
 * `notifications.*`. Kept as plain strings for the same reason
 * send-activity-reminders does: four or five short lines do not justify
 * shipping i18next into an edge function, and nothing in the app's own
 * catalogue is reachable from here.
 */
function textFor(claim: Claim): { title: string; body: string } {
  const sv = claim.locale === 'sv';
  const name = (claim.payload.sender_name as string | undefined) ?? (sv ? 'Någon' : 'Someone');

  switch (claim.type) {
    case 'friend_request':
      return {
        title: sv ? `${name} har skickat en vänförfrågan` : `${name} sent you a friend request`,
        body: sv
          ? 'Tryck för att acceptera eller avböja den på din vänsida.'
          : 'Tap to accept or decline it on your Friends page.',
      };
    case 'friend_accepted':
      return {
        title: sv ? `${name} accepterade din vänförfrågan` : `${name} accepted your friend request`,
        body: sv
          ? 'Nu kan ni dela platser och listor med varandra.'
          : 'You can now share places and lists with each other.',
      };
    case 'list_share': {
      const listName = (claim.payload.list_name as string | undefined) ?? (sv ? 'Namnlös' : 'Untitled');
      return {
        title: sv ? `Delade listan "${listName}" med dig` : `Shared the list "${listName}" with you`,
        body: sv ? `Delad av ${name}` : `Shared by ${name}`,
      };
    }
    // Answered on the event's page (0176), so a tap opens the event.
    case 'cohost_invite': {
      const eventName = (claim.payload.location_name as string | undefined) ?? (sv ? 'ett evenemang' : 'an event');
      return {
        title: sv ? `${name} vill att du blir medvärd` : `${name} asked you to co-host`,
        body: sv
          ? `${eventName}. Öppna evenemanget för att svara.`
          : `${eventName}. Open the event to accept or decline.`,
      };
    }
    // An invitation, not a grant (0169): the role is theirs to accept.
    case 'role_invite':
      return {
        // Ambassador is what people read; the role is 'superuser' underneath (2026-12-19).
        title: sv ? 'Du är inbjuden att bli LocaStar-ambassadör' : 'You’re invited to become a LocaStar Ambassador',
        body: sv
          ? `${name} bjöd in dig tack vare det du har bidragit med. Svara i appen.`
          : `${name} invited you because of what you have added. Answer in the app.`,
      };
    case 'role_granted':
      return {
        title: sv ? 'Du är nu LocaStar-ambassadör 🎉' : 'You’re now a LocaStar Ambassador 🎉',
        body: sv
          ? 'Tack för allt du har bidragit med till LocaStar.'
          : 'Thank you for everything you’ve contributed to LocaStar.',
      };
    case 'event_cancelled': {
      const ev = (claim.payload.location_name as string | undefined) ?? (sv ? 'Ett evenemang' : 'An event');
      const reason = claim.payload.reason as string | undefined;
      return {
        title: sv ? `${ev} är inställt` : `${ev} is cancelled`,
        body: reason ? `"${reason}"` : sv ? 'Värden har ställt in det.' : 'The host has cancelled it.',
      };
    }
    case 'event_changed': {
      const ev = (claim.payload.location_name as string | undefined) ?? (sv ? 'Ett evenemang' : 'An event');
      const what = Array.isArray(claim.payload.what) ? (claim.payload.what as string[]) : [];
      const date = what.includes('date');
      const place = what.includes('address');
      return {
        title:
          date && place
            ? sv ? `${ev} har fått ny tid och ny plats` : `${ev} has a new time and a new place`
            : date
              ? sv ? `${ev} har fått ny tid` : `${ev} has a new date or time`
              : sv ? `${ev} har flyttat till en ny plats` : `${ev} has moved to a new place`,
        body: sv ? 'Tryck för att se vad som gäller nu.' : 'Tap to see the details.',
      };
    }
    case 'event_handed_over': {
      const ev = (claim.payload.location_name as string | undefined) ?? (sv ? 'evenemanget' : 'the event');
      return {
        title: sv ? `Du är nu värd för ${ev}` : `You are now the host of ${ev}`,
        body: sv ? 'Den förra värden har lämnat Locastar.' : 'The previous host has left Locastar.',
      };
    }
    case 'list_lost': {
      const listName = (claim.payload.list_name as string | undefined) ?? (sv ? 'En lista' : 'A list');
      return {
        title: sv ? `${listName} finns inte längre` : `${listName} is no longer available`,
        body: sv ? 'Den som gjorde listan har tagit bort den eller gjort den privat.' : 'Its owner has deleted it or made it private.',
      };
    }
    case 'report_fixed': {
      const place = (claim.payload.location_name as string | undefined) ?? (sv ? 'platsen' : 'the place');
      return {
        title: sv ? 'Tack!' : 'Thank you!',
        body: sv ? `Det du rapporterade om ${place} är rättat.` : `What you reported about ${place} is fixed.`,
      };
    }
    case 'report_upheld':
      // One text for Remove and Warn, so it never says somebody was warned.
      return {
        title: sv ? 'Tack!' : 'Thank you!',
        body: sv ? 'Vi har tagit hand om det du rapporterade. Du fick 5 poäng.' : 'We have dealt with what you reported. You got 5 points.',
      };
    case 'claim_answered': {
      const place = (claim.payload.location_name as string | undefined) ?? (sv ? 'platsen' : 'the place');
      const yes = claim.payload.approved === true;
      return {
        title: yes
          ? sv ? `Din ansökan om ${place} är godkänd` : `Your claim for ${place} is approved`
          : sv ? `Din ansökan om ${place} godkändes inte` : `Your claim for ${place} was not approved`,
        body: yes ? (sv ? 'Nu kan du redigera sidan.' : 'You can now edit the page.') : sv ? 'Tryck för att läsa mer.' : 'Tap to read more.',
      };
    }
    case 'appeal_answered': {
      const yes = claim.payload.accepted === true;
      return {
        title: yes ? (sv ? 'Din överklagan är godkänd' : 'Your appeal is approved') : sv ? 'Din överklagan godkändes inte' : 'Your appeal was not approved',
        body: yes ? (sv ? 'Ditt konto är inte längre begränsat.' : 'Your account is no longer restricted.') : sv ? 'Tryck för att läsa svaret.' : 'Tap to read the answer.',
      };
    }
    case 'ban_suggestion_answered': {
      const who = (claim.payload.username as string | undefined) ?? (sv ? 'personen' : 'the person');
      const yes = claim.payload.banned === true;
      return {
        title: yes
          ? sv ? `Ditt förslag att stänga av ${who} godkändes` : `Your suggestion to ban ${who} was approved`
          : sv ? `Ditt förslag att stänga av ${who} godkändes inte` : `Your suggestion to ban ${who} was not approved`,
        body: sv ? 'En admin har bestämt.' : 'An admin has decided.',
      };
    }
    // A share of a private event is an invitation (0199 adds `private`).
    case 'share':
      if (claim.payload.private === true) {
        const ev = (claim.payload.location_name as string | undefined) ?? (sv ? 'ett evenemang' : 'an event');
        const note = claim.payload.note as string | undefined;
        return {
          title: sv ? `${name} har bjudit in dig till ${ev}` : `${name} invited you to ${ev}`,
          body: note ? `"${note}"` : sv ? 'Kommer du? Svara i appen.' : 'Are you coming? Answer in the app.',
        };
      }
    // falls through
    default: {
      const note = claim.payload.note as string | undefined;
      const locationName =
        (claim.payload.location_name as string | undefined) ?? (sv ? 'en plats' : 'a location');
      return {
        title: note ? `"${note}"` : sv ? `Delade ${locationName} med dig` : `Shared ${locationName} with you`,
        body: sv ? `Delad av ${name}` : `Shared by ${name}`,
      };
    }
  }
}

/** Enough for the app to open the right screen when tapped, same as reminders. */
function dataFor(claim: Claim): Record<string, unknown> {
  switch (claim.type) {
    case 'friend_request':
    case 'friend_accepted':
      return { screen: 'friends' };
    case 'list_share':
      return { listId: claim.payload.list_id };
    case 'role_granted':
    case 'role_invite':
    case 'list_lost':
    case 'appeal_answered':
    case 'ban_suggestion_answered':
    case 'report_upheld':
      return { screen: 'notifications' };
    // The page still opens for 7 days after a cancellation (0194), and a
    // removed claim target simply shows "not found".
    case 'event_cancelled':
    case 'event_changed':
    case 'event_handed_over':
    case 'report_fixed':
    case 'claim_answered':
      return claim.payload.location_id ? { locationId: claim.payload.location_id } : { screen: 'notifications' };
    case 'share':
    default:
      return { locationId: claim.payload.location_id };
  }
}

type ExpoTicket = {
  status: 'ok' | 'error';
  id?: string;
  message?: string;
  details?: { error?: string };
};

function json(body: unknown, status: number) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405);

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!supabaseUrl || !serviceKey) {
    return json({ error: 'missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY' }, 500);
  }

  const claimRes = await fetch(`${supabaseUrl}/rest/v1/rpc/claim_pending_notification_pushes`, {
    method: 'POST',
    headers: {
      apikey: serviceKey,
      Authorization: `Bearer ${serviceKey}`,
      'Content-Type': 'application/json',
    },
    body: '{}',
  });

  if (!claimRes.ok) {
    return json({ error: 'claim failed', status: claimRes.status, body: await claimRes.text() }, 502);
  }

  const claims = (await claimRes.json()) as Claim[];
  if (claims.length === 0) return json({ claimed: 0, sent: 0, failed: 0 }, 200);

  const messages = claims.map((c) => {
    const { title, body } = textFor(c);
    return { to: c.push_token, title, body, sound: 'default', data: dataFor(c) };
  });

  let sent = 0;
  let failed = 0;
  const errors: string[] = [];

  for (let i = 0; i < messages.length; i += BATCH_SIZE) {
    const batch = messages.slice(i, i + BATCH_SIZE);
    try {
      const res = await fetch(EXPO_PUSH_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(batch),
      });

      if (!res.ok) {
        failed += batch.length;
        errors.push(`expo ${res.status}: ${(await res.text()).slice(0, 200)}`);
        continue;
      }

      const body = (await res.json()) as { data?: ExpoTicket[] };
      for (const ticket of body.data ?? []) {
        if (ticket.status === 'ok') sent += 1;
        else {
          failed += 1;
          if (errors.length < 10) errors.push(ticket.details?.error ?? ticket.message ?? 'unknown');
        }
      }
    } catch (error) {
      failed += batch.length;
      errors.push(error instanceof Error ? error.message : String(error));
    }
  }

  return json({ claimed: claims.length, sent, failed, errors: errors.slice(0, 10) }, 200);
});

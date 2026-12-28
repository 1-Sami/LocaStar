/*
 * "Correct it" on a report opens the edit form, and saving there closes the
 * report. The toast that says so belongs on the reports screen the moderator
 * returns to, not on the form that is closing, so the form leaves it here and
 * the reports screen takes it when it comes back into focus.
 */
let waiting: string | null = null;

export function leaveCorrectedToast(message: string) {
  waiting = message;
}

export function takeCorrectedToast(): string | null {
  const message = waiting;
  waiting = null;
  return message;
}

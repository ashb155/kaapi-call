let show: (text: string, isProblem?: boolean) => void = () => {};

/** Shows a message in the app's one place for them, where a phone's screen always has it, and reads it aloud. */
export const say: typeof show = (text, isProblem) => show(text, isProblem);

/** For the component that is that place. */
export const onSay = (fn: typeof show) => {
  show = fn;
};

/** What is on screen after `text`. A new `n` is read aloud again. A problem that is still there isn't: it only stays longer. */
export const next = (shown: { text: string; n: number }, text: string, isProblem = false) => ({
  text,
  n: isProblem && text === shown.text ? shown.n : shown.n + 1,
});

let show: (text: string) => void = () => {};

/** Shows a message in the app's one place for them, where a phone's screen always has it, and reads it aloud. */
export const say = (text: string) => show(text);

/** For the component that is that place. */
export const onSay = (fn: typeof show) => {
  show = fn;
};

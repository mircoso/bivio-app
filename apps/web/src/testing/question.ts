/** A question hears no pointer at first: a test waits, as who reads it does, before answering. */
export const readTheQuestion = () => new Promise<void>((resolve) => setTimeout(resolve, 320));

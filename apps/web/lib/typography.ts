/** Turns the straight apostrophes of source code into the curly ones of print. */
export const curly = (text: string): string => text.replace(/(\p{L})'(?=\p{L}|\s|$)/gu, "$1\u2019");

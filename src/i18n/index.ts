import { en } from "./en";
import { ru } from "./ru";

const { LC_ALL, LC_MESSAGES, LANG } = process.env;
const locale =
	LC_ALL ||
	LC_MESSAGES ||
	LANG ||
	Intl.DateTimeFormat().resolvedOptions().locale;
export const isRussian = /^ru(?:$|[-_.@])/i.test(locale);
export const messages = isRussian ? ru : en;

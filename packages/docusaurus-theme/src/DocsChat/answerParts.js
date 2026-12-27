// Wszystko, co jest potrzebne dopiero do pokazania odpowiedzi: ślad pracy, karty źródeł i markdown
// (react-markdown + bloki kodu, większość wagi widgetu). Pobiera się po otwarciu panelu — importować
// WYŁĄCZNIE przez import() (DocsChat/index.js); zwykły import oddaje ten kod każdej stronie gospodarza.
export { default as ThinkingTrace } from "./ThinkingTrace";
export { default as ContextCards } from "./ContextCards";
export { default as MarkdownAnswer } from "./StreamingAnswer/MarkdownAnswer";

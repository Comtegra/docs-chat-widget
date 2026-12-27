// Panel montowany w Root stoi poza układem strony, więc nie ma nad nim ColorModeProvider, którego
// wymaga @theme/CodeBlock. Wtedy renderujemy prosty blok w kolorach tokenów ai-* (idą za
// data-theme strony, bez drugiego providera). Panel wewnątrz układu dostaje blok motywu.
import React, { useState } from "react";
import ThemeCodeBlock from "@theme/CodeBlock";
import { useColorMode } from "@docusaurus/theme-common";
import { translate } from "@docusaurus/Translate";
import styles from "./styles.module.css";

function useHasColorMode() {
  try {
    useColorMode(); // sam useContext — poza providerem rzuca
    return true;
  } catch {
    return false;
  }
}

function PlainCodeBlock({ children }) {
  const [copied, setCopied] = useState(false);
  const copy = () => navigator.clipboard?.writeText(children).then(() => setCopied(true), () => {});
  return (
    <div className={styles.plainCode}>
      <button type="button" className={styles.actionButton} onClick={copy}>
        {copied
          ? translate({ id: "theme.CodeBlock.copied", message: "Copied" })
          : translate({ id: "theme.CodeBlock.copy", message: "Copy" })}
      </button>
      <pre tabIndex={0}>
        <code>{children}</code>
      </pre>
    </div>
  );
}

export default function ThemeOrPlainCodeBlock(props) {
  return useHasColorMode() ? <ThemeCodeBlock {...props} /> : <PlainCodeBlock {...props} />;
}

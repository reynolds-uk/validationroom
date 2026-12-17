import type { MDXComponents } from "mdx/types";
import Link from "next/link";
import type { ReactNode } from "react";

import { slugify } from "@/lib/slug";

/** The plain text of a heading, whatever it is made of. */
function textOf(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") {
    return String(node);
  }
  if (Array.isArray(node)) {
    return node.map(textOf).join("");
  }
  if (node !== null && typeof node === "object" && "props" in node) {
    return textOf((node as { props: { children?: ReactNode } }).props.children);
  }
  return "";
}

export function useMDXComponents(components: MDXComponents): MDXComponents {
  return {
    a: ({ href, children, ...rest }) =>
      href && href.startsWith("/") ? (
        <Link href={href} {...rest}>
          {children}
        </Link>
      ) : (
        <a href={href} rel="noreferrer noopener" {...rest}>
          {children}
        </a>
      ),
    // Headings get ids, for the list of what is on the page and for links to a section.
    h2: ({ children, ...rest }) => (
      <h2 id={slugify(textOf(children))} {...rest}>
        {children}
      </h2>
    ),
    h3: ({ children, ...rest }) => (
      <h3 id={slugify(textOf(children))} {...rest}>
        {children}
      </h3>
    ),
    // Scrollable regions need to be reachable from the keyboard.
    pre: (props) => <pre tabIndex={0} {...props} />,
    table: (props) => <table tabIndex={0} {...props} />,
    ...components,
  };
}

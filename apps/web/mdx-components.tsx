import type { MDXComponents } from "mdx/types";
import Link from "next/link";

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
    // Scrollable regions need to be reachable from the keyboard.
    pre: (props) => <pre tabIndex={0} {...props} />,
    table: (props) => <table tabIndex={0} {...props} />,
    ...components,
  };
}

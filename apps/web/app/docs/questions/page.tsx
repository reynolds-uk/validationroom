import type { Metadata } from "next";

import { FAQS } from "@/lib/site";
import { curly } from "@/lib/typography";

export const metadata: Metadata = {
  title: "Questions",
  description:
    "What ValidationRoom is, who needs it, which coding agents and apps it works with, what it touches, what it doesn't check and what a passing run means.",
  alternates: { canonical: "/docs/questions" },
};

export default function QuestionsPage() {
  return (
    <>
      <h1>Questions</h1>
      {FAQS.map((faq) => (
        <section key={faq.question}>
          <h2>{curly(faq.question)}</h2>
          <p>{curly(faq.answer)}</p>
        </section>
      ))}
    </>
  );
}

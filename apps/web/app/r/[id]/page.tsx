import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { ReceiptView } from "@/components/receipt-view";
import { shortCommit } from "@/lib/format";
import { sampleReceipt, sampleReceiptId, sampleRuleText } from "@/lib/sample-receipt";

export const dynamicParams = false;

type PageProps = {
  params: Promise<{ id: string }>;
};

export function generateStaticParams() {
  return [{ id: sampleReceiptId }];
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { id } = await params;
  return {
    title: `Receipt ${id}`,
    description: `Receipt for ${sampleReceipt.subject.repo} at commit ${shortCommit(
      sampleReceipt.subject.commit,
    )}.`,
  };
}

export default async function ReceiptPage({ params }: PageProps) {
  const { id } = await params;
  if (id !== sampleReceiptId) {
    notFound();
  }

  return (
    <div className="vr-container py-12 sm:py-16">
      <div className="mx-auto max-w-[56rem]">
        <p className="vr-eyebrow">Public receipt</p>
        <h1 className="vr-heading mt-3 break-all text-2xl font-semibold sm:text-3xl">
          {sampleReceipt.run.id}
        </h1>
        <p className="mt-3 text-sm text-[var(--muted)]">
          Example data. The receipt log and its API arrive with M6.
        </p>
        <div className="mt-8">
          <ReceiptView receipt={sampleReceipt} ruleText={sampleRuleText} />
        </div>
      </div>
    </div>
  );
}

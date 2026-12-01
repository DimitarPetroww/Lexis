import { messages } from "@/config/messages";
import { InvoiceReader } from "@/features/invoice/components/InvoiceReader";

export default function Home() {
  return (
    <main className="mx-auto w-full max-w-5xl px-4 py-10 sm:px-6 sm:py-14">
      <header className="mb-8 max-w-2xl space-y-2">
        <h1 className="flex flex-wrap items-baseline gap-x-3 text-3xl font-semibold tracking-tight text-fg sm:text-4xl">
          <span>{messages.app.name}</span>
          <span className="text-lg font-normal tracking-normal text-fg-muted sm:text-xl">
            {messages.app.subtitle}
          </span>
        </h1>
        <p className="text-base text-fg-muted">{messages.app.tagline}</p>
      </header>
      <InvoiceReader />
    </main>
  );
}

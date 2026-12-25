import { prepareCompressor } from "./core/compress";

function restrict(content: string) {
  const policy = document.createElement("meta");
  policy.httpEquiv = "Content-Security-Policy";
  policy.content = content;
  document.head.append(policy);
}

export async function enterPrivateMode() {
  // A Blob worker inherits the policies in force at creation, not later changes.
  // Block even same-origin script imports before its first instruction.
  restrict("default-src 'none'; worker-src blob:; base-uri 'none'; form-action 'none'");
  await prepareCompressor();
  restrict("worker-src 'none'");
}

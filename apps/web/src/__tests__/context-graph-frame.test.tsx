import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockedUseSession } = vi.hoisted(() => ({
  mockedUseSession: vi.fn(),
}));

vi.mock("next-auth/react", () => ({
  useSession: mockedUseSession,
}));

import { ContextGraphFrame } from "@/components/context-graph/context-graph-frame";

describe("ContextGraphFrame", () => {
  beforeEach(() => {
    process.env.NEXT_PUBLIC_CONTEXT_ENGINEERING_URL = "http://localhost:5300";
    mockedUseSession.mockReturnValue({
      data: { accessToken: "test-access-token" },
      status: "authenticated",
    });
  });

  it("sends the session token only to the configured iframe origin", () => {
    render(<ContextGraphFrame />);

    const iframe = screen.getByTitle("WealthWise Knowledge Graph") as HTMLIFrameElement;
    const postMessage = vi.spyOn(iframe.contentWindow!, "postMessage");
    fireEvent.load(iframe);

    expect(iframe.src).toBe("http://localhost:5300/ui");
    expect(iframe.src).not.toContain("test-access-token");
    expect(postMessage).toHaveBeenCalledWith(
      { type: "wealthwise-context-graph-auth", token: "test-access-token" },
      "http://localhost:5300"
    );
  });

  it("does not render the iframe for an invalid service URL", () => {
    process.env.NEXT_PUBLIC_CONTEXT_ENGINEERING_URL = "javascript:alert(1)";

    render(<ContextGraphFrame />);

    expect(screen.queryByTitle("WealthWise Knowledge Graph")).toBeNull();
    expect(screen.getByRole("alert").textContent).toContain("not configured");
  });
});

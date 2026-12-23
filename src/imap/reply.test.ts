import { describe, it, expect } from "vitest";
import {
  splitAddressList,
  addressOf,
  replySubject,
  replyRecipients,
  replyReferences,
} from "./reply.js";

// ---------------------------------------------------------------------------
// splitAddressList / addressOf
// ---------------------------------------------------------------------------

describe("splitAddressList", () => {
  it("returns an empty list for empty input", () => {
    expect(splitAddressList(undefined)).toEqual([]);
    expect(splitAddressList("")).toEqual([]);
    expect(splitAddressList(" , ")).toEqual([]);
  });

  it("splits plain addresses", () => {
    expect(splitAddressList("a@example.com, b@example.com")).toEqual([
      "a@example.com",
      "b@example.com",
    ]);
  });

  it("does not split on commas inside a quoted display name", () => {
    expect(
      splitAddressList('"Doe, Jane" <jane@example.com>, bob@example.com')
    ).toEqual(['"Doe, Jane" <jane@example.com>', "bob@example.com"]);
  });

  it("handles escaped quotes and comments", () => {
    expect(
      splitAddressList('"A \\"x, y\\" B" <a@example.com>, b@example.com (Bob, Jr)')
    ).toEqual(['"A \\"x, y\\" B" <a@example.com>', "b@example.com (Bob, Jr)"]);
  });
});

describe("addressOf", () => {
  it("extracts and lower-cases the bare address", () => {
    expect(addressOf("Jane Doe <Jane@Example.com>")).toBe("jane@example.com");
    expect(addressOf('"Doe, Jane" <jane@example.com>')).toBe("jane@example.com");
    expect(addressOf("  ME@Example.COM ")).toBe("me@example.com");
    expect(addressOf("bob@example.com (Bob)")).toBe("bob@example.com");
  });
});

// ---------------------------------------------------------------------------
// replySubject
// ---------------------------------------------------------------------------

describe("replySubject", () => {
  it("adds Re: to a fresh subject", () => {
    expect(replySubject("Budget")).toBe("Re: Budget");
  });

  it("keeps a single existing Re:", () => {
    expect(replySubject("Re: Budget")).toBe("Re: Budget");
  });

  it("matches existing prefixes case-insensitively", () => {
    expect(replySubject("RE: Budget")).toBe("Re: Budget");
    expect(replySubject("re:Budget")).toBe("Re: Budget");
    expect(replySubject("Re : Budget")).toBe("Re: Budget");
  });

  it("collapses repeated prefixes", () => {
    expect(replySubject("Re: RE: re: Budget")).toBe("Re: Budget");
  });

  it("does not treat words starting with 're' as a prefix", () => {
    expect(replySubject("Review: Q3")).toBe("Re: Review: Q3");
  });
});

// ---------------------------------------------------------------------------
// replyRecipients
// ---------------------------------------------------------------------------

describe("replyRecipients", () => {
  const me = "me@example.com";

  it("replies to From when there is no Reply-To", () => {
    const r = replyRecipients(
      { from: "alice@example.com", to: me },
      [me],
      false
    );
    expect(r).toEqual({ to: ["alice@example.com"], cc: [] });
  });

  it("replies to Reply-To instead of From", () => {
    const r = replyRecipients(
      {
        from: "alice@example.com",
        to: me,
        replyTo: "list@example.com",
      },
      [me],
      false
    );
    expect(r).toEqual({ to: ["list@example.com"], cc: [] });
  });

  it("reply-all keeps the original Cc", () => {
    const r = replyRecipients(
      {
        from: "alice@example.com",
        to: `${me}, bob@example.com`,
        cc: "carol@example.com",
      },
      [me],
      true
    );
    expect(r).toEqual({
      to: ["alice@example.com"],
      cc: ["bob@example.com", "carol@example.com"],
    });
  });

  it("removes the user's own address case-insensitively, incl. display-name forms", () => {
    const r = replyRecipients(
      {
        from: "alice@example.com",
        to: '"Me Myself" <ME@Example.com>, bob@example.com',
        cc: "Me@EXAMPLE.com",
      },
      [me],
      true
    );
    expect(r).toEqual({ to: ["alice@example.com"], cc: ["bob@example.com"] });
  });

  it("does not repeat To addresses in Cc and removes duplicates", () => {
    const r = replyRecipients(
      {
        from: "Alice <alice@example.com>",
        to: "ALICE@example.com, bob@example.com",
        cc: "Bob B <bob@example.com>",
      },
      [me],
      true
    );
    expect(r).toEqual({
      to: ["Alice <alice@example.com>"],
      cc: ["bob@example.com"],
    });
  });

  it("keeps display names that contain commas intact", () => {
    const r = replyRecipients(
      {
        from: '"Doe, Jane" <jane@example.com>',
        to: `${me}, "Smith, Bob" <bob@example.com>`,
      },
      [me],
      true
    );
    expect(r).toEqual({
      to: ['"Doe, Jane" <jane@example.com>'],
      cc: ['"Smith, Bob" <bob@example.com>'],
    });
  });

  it("a reply to the user's own sent message goes to its recipients", () => {
    const r = replyRecipients(
      {
        from: `Me <${me}>`,
        to: "alice@example.com, bob@example.com",
        cc: "carol@example.com",
      },
      [me],
      true
    );
    expect(r).toEqual({
      to: ["alice@example.com", "bob@example.com"],
      cc: ["carol@example.com"],
    });
  });

  it("without reply-all, a reply to the user's own message omits its Cc", () => {
    const r = replyRecipients(
      {
        from: me,
        to: "alice@example.com",
        cc: "carol@example.com",
      },
      [me],
      false
    );
    expect(r).toEqual({ to: ["alice@example.com"], cc: [] });
  });

  it("skips empty groups such as undisclosed-recipients", () => {
    const r = replyRecipients(
      { from: "alice@example.com", to: "undisclosed-recipients:;" },
      [me],
      true
    );
    expect(r).toEqual({ to: ["alice@example.com"], cc: [] });
  });

  it("a note to self is answered to the user", () => {
    const r = replyRecipients({ from: me, to: me }, [me], true);
    expect(r).toEqual({ to: [me], cc: [] });
  });
});

// ---------------------------------------------------------------------------
// replyReferences
// ---------------------------------------------------------------------------

describe("replyReferences", () => {
  it("uses the parent Message-ID when the parent has no References", () => {
    expect(replyReferences(undefined, "<p@example.com>")).toBe("<p@example.com>");
  });

  it("appends the parent Message-ID to the parent's References", () => {
    expect(
      replyReferences("<a@example.com> <b@example.com>", "<p@example.com>")
    ).toBe("<a@example.com> <b@example.com> <p@example.com>");
  });

  it("removes duplicates and normalises whitespace", () => {
    expect(
      replyReferences(
        "<a@example.com>\r\n <b@example.com>  <a@example.com> <p@example.com>",
        "<p@example.com>"
      )
    ).toBe("<a@example.com> <b@example.com> <p@example.com>");
  });
});

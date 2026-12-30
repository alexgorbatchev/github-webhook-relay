import { describe, expect, it } from "bun:test";
import { deriveSubject, toSubjectToken } from "../deriveSubject";

describe("deriveSubject", () => {
  it("builds github.<owner>.<repo>.<event>.<action> with lowercased tokens", () => {
    const payload = { action: "Opened", repository: { name: "Issues", owner: { login: "Octocat" } } };
    expect(deriveSubject(payload, "issues")).toBe("github.octocat.issues.issues.opened");
  });

  it("replaces characters outside [a-z0-9_-] with underscores", () => {
    const payload = { action: "review_requested", repository: { name: "My.Repo name", owner: { login: "Alex*Org>" } } };
    expect(deriveSubject(payload, "pull_request")).toBe("github.alex_org_.my_repo_name.pull_request.review_requested");
  });

  it("uses none for a missing action, as a push has", () => {
    const payload = { ref: "refs/heads/main", repository: { name: "foo", owner: { login: "alex" } } };
    expect(deriveSubject(payload, "push")).toBe("github.alex.foo.push.none");
  });

  it("falls back to the organization for events without a repository", () => {
    expect(deriveSubject({ action: "member_added", organization: { login: "Acme" } }, "organization")).toBe(
      "github.acme.none.organization.member_added",
    );
  });

  it("prefers the repository owner over the organization", () => {
    const payload = { repository: { name: "r", owner: { login: "owner" } }, organization: { login: "org" } };
    expect(deriveSubject(payload, "ping")).toBe("github.owner.r.ping.none");
  });

  it("uses none for every field of a payload that is not an object", () => {
    expect(deriveSubject([1, 2], null)).toBe("github.none.none.none.none");
    expect(deriveSubject(null, "ping")).toBe("github.none.none.ping.none");
    expect(deriveSubject({ repository: "text" }, "ping")).toBe("github.none.none.ping.none");
  });
});

describe("toSubjectToken", () => {
  it("maps missing and empty values to none", () => {
    expect(toSubjectToken(undefined)).toBe("none");
    expect(toSubjectToken(null)).toBe("none");
    expect(toSubjectToken("")).toBe("none");
  });

  it("stringifies non-string values before sanitising them", () => {
    expect(toSubjectToken(42)).toBe("42");
    expect(toSubjectToken(true)).toBe("true");
    expect(toSubjectToken({ a: 1 })).toBe("__a__1_");
  });
});

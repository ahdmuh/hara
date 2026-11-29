import { describe, expect, test } from "bun:test";
import { emailCode, invitation, passwordReset } from "./Templates";

describe("invitation", () =>
{
    const email = invitation("Jordan Lee", "jordan@clinic.example", "Temp-Pass-123");

    test("carries the sign-in details in both the html and plain text", () =>
    {
        for (const body of [email.html, email.text])
        {
            expect(body).toContain("jordan@clinic.example");
            expect(body).toContain("Temp-Pass-123");
            expect(body).toContain("https://portal.projecthara.ca/login");
            expect(body).toContain("HARA Team");
        }
    });

    test("escapes names so they cannot inject markup", () =>
    {
        const hostile = invitation("<img src=x onerror=alert(1)>", "a@b.example", "x");
        expect(hostile.html).not.toContain("<img src=x");
        expect(hostile.html).toContain("&lt;img src=x onerror=alert(1)&gt;");
    });
});

describe("passwordReset", () =>
{
    test("carries the temporary password under a security subject", () =>
    {
        const email = passwordReset("Jordan Lee", "jordan@clinic.example", "Temp-Pass-456");
        expect(email.subject).toBe("Security: Password Reset");
        expect(email.text).toContain("Temp-Pass-456");
    });
});

describe("emailCode", () =>
{
    test("carries the code and says what it is for", () =>
    {
        const signUp = emailCode("Avery", "signUp", "482915");
        const reset = emailCode("Avery", "reset", "482915");
        expect(signUp.subject).toBe("Security: Verify Your Email");
        expect(reset.subject).toBe("Security: Reset Your Password");
        expect(signUp.text).toContain("482915");
        expect(reset.html).toContain("482915");
    });
});

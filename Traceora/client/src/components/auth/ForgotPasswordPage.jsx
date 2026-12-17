import { useState } from "react";
import { Link } from "react-router-dom";
import { Code2, Sun, Moon, Mail } from "lucide-react";
import { useAuth } from "../../context/authContextDef";

function ForgotPasswordPage() {
  const { forgotPassword, theme, toggleTheme } = useAuth();
  const [email, setEmail] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [resultMsg, setResultMsg] = useState("");

  async function handleSubmit(e) {
    e.preventDefault();
    setError("");
    setResultMsg("");

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim())) {
      setError("Please enter a valid email address.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await forgotPassword(email.trim());
      setResultMsg(res.message);
    } catch (err) {
      setError(err.response?.data?.error || "Unable to process password reset request.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="authPageShell" data-theme={theme}>
      <header className="authTopBar">
        <Link to="/" className="ideBrand authBrandLink">
          <span className="brandMark"><Code2 size={15} /></span>
          <strong>Traceora</strong>
        </Link>
        <div className="authTopActions">
          <Link to="/login" className="navTextLink">Back to Sign In</Link>
          <button type="button" className="navIconBtn" onClick={toggleTheme} aria-label="Toggle theme">
            {theme === "dark" ? <Sun size={15} /> : <Moon size={15} />}
          </button>
        </div>
      </header>

      <main className="authCenterWrap">
        <form className="authCard" onSubmit={handleSubmit} noValidate>
          <div className="authCardHeader">
            <h1>Reset your password</h1>
            <p>Enter your account email to request a single-use expiring reset token.</p>
          </div>

          {error && <div className="authAlert error" role="alert">{error}</div>}
          {resultMsg && <div className="authAlert success">{resultMsg}</div>}

          <div className="authField">
            <label htmlFor="forgot-email">Account Email</label>
            <input
              id="forgot-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="developer@example.com"
              required
            />
          </div>

          <button type="submit" className="authPrimaryBtn" disabled={submitting}>
            <Mail size={15} />
            <span>{submitting ? "Processing..." : "Request Reset"}</span>
          </button>

          <p className="authFooterText">
            Already have a reset token?{" "}
            <Link to="/reset-password" className="authInlineLink">Enter reset token</Link>
          </p>
        </form>
      </main>
    </div>
  );
}

export default ForgotPasswordPage;

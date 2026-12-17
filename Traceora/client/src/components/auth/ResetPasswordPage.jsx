import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Code2, Sun, Moon, KeyRound, Eye, EyeOff } from "lucide-react";
import { useAuth } from "../../context/authContextDef";

function ResetPasswordPage() {
  const { resetPassword, theme, toggleTheme } = useAuth();
  const [searchParams] = useSearchParams();

  const [token, setToken] = useState(searchParams.get("token") || "");
  const [newPassword, setNewPassword] = useState("");
  const [confirmNewPassword, setConfirmNewPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  async function handleSubmit(e) {
    e.preventDefault();
    setError("");
    setSuccess("");

    if (!token.trim()) {
      setError("Reset token is required.");
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setError("Passwords do not match.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await resetPassword({ token: token.trim(), newPassword, confirmNewPassword });
      setSuccess(res.message);
    } catch (err) {
      setError(err.response?.data?.error || "Password reset failed.");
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
          <Link to="/login" className="navTextLink">Sign In</Link>
          <button type="button" className="navIconBtn" onClick={toggleTheme} aria-label="Toggle theme">
            {theme === "dark" ? <Sun size={15} /> : <Moon size={15} />}
          </button>
        </div>
      </header>

      <main className="authCenterWrap">
        <form className="authCard" onSubmit={handleSubmit} noValidate>
          <div className="authCardHeader">
            <h1>Set New Password</h1>
            <p>Tokens are single-use and expire after 15 minutes.</p>
          </div>

          {error && <div className="authAlert error" role="alert">{error}</div>}
          {success && (
            <div className="authAlert success">
              {success} <Link to="/login" className="authInlineLink">Go to Sign In</Link>
            </div>
          )}

          <div className="authField">
            <label htmlFor="reset-token">Reset Token</label>
            <input
              id="reset-token"
              type="text"
              value={token}
              onChange={(e) => setToken(e.target.value)}
              placeholder="Paste single-use reset token"
              required
            />
          </div>

          <div className="authField">
            <label htmlFor="reset-pw">New Password</label>
            <div className="passwordInputWrap">
              <input
                id="reset-pw"
                type={showPassword ? "text" : "password"}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="8+ chars (A-z, 0-9)"
                required
              />
              <button
                type="button"
                className="passwordToggleBtn"
                onClick={() => setShowPassword((s) => !s)}
                aria-label="Toggle password visibility"
              >
                {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
              </button>
            </div>
          </div>

          <div className="authField">
            <label htmlFor="reset-pw2">Confirm New Password</label>
            <input
              id="reset-pw2"
              type={showPassword ? "text" : "password"}
              value={confirmNewPassword}
              onChange={(e) => setConfirmNewPassword(e.target.value)}
              required
            />
          </div>

          <button type="submit" className="authPrimaryBtn" disabled={submitting}>
            <KeyRound size={15} />
            <span>{submitting ? "Resetting..." : "Update Password"}</span>
          </button>
        </form>
      </main>
    </div>
  );
}

export default ResetPasswordPage;

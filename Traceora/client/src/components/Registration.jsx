import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Code2, Eye, EyeOff, Sun, Moon, UserPlus, ArrowRight, Check } from "lucide-react";
import { useAuth } from "../context/authContextDef";

function Registration() {
  const { signup, theme, toggleTheme } = useAuth();
  const navigate = useNavigate();

  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  const checks = {
    len: password.length >= 8,
    upper: /[A-Z]/.test(password),
    lower: /[a-z]/.test(password),
    num: /[0-9]/.test(password),
  };

  async function handleSubmit(e) {
    e.preventDefault();
    setError("");

    if (!/^[a-zA-Z0-9_-]{3,32}$/.test(username.trim())) {
      setError("Username must be 3–32 characters (letters, numbers, _, -).");
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim())) {
      setError("Please enter a valid email address.");
      return;
    }
    if (!checks.len || !checks.upper || !checks.lower || !checks.num) {
      setError("Password must be at least 8 characters with uppercase, lowercase, and a number.");
      return;
    }
    if (password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }

    setSubmitting(true);
    try {
      await signup({
        username: username.trim(),
        email: email.trim(),
        password,
        confirmPassword,
      });
      navigate("/dashboard", { replace: true });
    } catch (err) {
      setError(err.response?.data?.error || "Could not create account.");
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
          <Link to="/" className="navTextLink">
            Guest IDE <ArrowRight size={13} />
          </Link>
          <button
            type="button"
            className="navIconBtn"
            onClick={toggleTheme}
            aria-label="Toggle color theme"
          >
            {theme === "dark" ? <Sun size={15} /> : <Moon size={15} />}
          </button>
        </div>
      </header>

      <main className="authCenterWrap">
        <form className="authCard" onSubmit={handleSubmit} noValidate>
          <div className="authCardHeader">
            <h1>Create Traceora Account</h1>
            <p>Save multi-file DSA projects, sync revisions safely, and trace everywhere.</p>
          </div>

          {error && <div className="authAlert error" role="alert">{error}</div>}

          <div className="authField">
            <label htmlFor="signup-username">Username</label>
            <input
              id="signup-username"
              type="text"
              autoComplete="username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="sumit_dev"
              required
            />
          </div>

          <div className="authField">
            <label htmlFor="signup-email">Email</label>
            <input
              id="signup-email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="developer@example.com"
              required
            />
          </div>

          <div className="authField">
            <label htmlFor="signup-password">Password</label>
            <div className="passwordInputWrap">
              <input
                id="signup-password"
                type={showPassword ? "text" : "password"}
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="At least 8 chars (A-z, 0-9)"
                required
              />
              <button
                type="button"
                className="passwordToggleBtn"
                onClick={() => setShowPassword((s) => !s)}
                aria-label={showPassword ? "Hide password" : "Show password"}
              >
                {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
              </button>
            </div>
            <div className="pwChecklist">
              <span className={checks.len ? "met" : ""}><Check size={11} /> 8+ chars</span>
              <span className={checks.upper ? "met" : ""}><Check size={11} /> Uppercase</span>
              <span className={checks.lower ? "met" : ""}><Check size={11} /> Lowercase</span>
              <span className={checks.num ? "met" : ""}><Check size={11} /> Number</span>
            </div>
          </div>

          <div className="authField">
            <label htmlFor="signup-confirm">Confirm Password</label>
            <input
              id="signup-confirm"
              type={showPassword ? "text" : "password"}
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Re-enter password"
              required
            />
          </div>

          <button type="submit" className="authPrimaryBtn" disabled={submitting}>
            <UserPlus size={15} />
            <span>{submitting ? "Creating account..." : "Create Account"}</span>
          </button>

          <p className="authFooterText">
            Already have an account?{" "}
            <Link to="/login" className="authInlineLink">
              Sign in
            </Link>
          </p>
        </form>
      </main>
    </div>
  );
}

export default Registration;

import { useState } from "react";
import { Link, useNavigate, useLocation } from "react-router-dom";
import { Code2, Eye, EyeOff, Sun, Moon, LogIn, ArrowRight } from "lucide-react";
import { useAuth } from "../context/authContextDef";

function Login() {
  const { login, theme, toggleTheme } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const redirectTo = location.state?.from || "/dashboard";

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  async function handleSubmit(e) {
    e.preventDefault();
    setError("");
    if (!email.trim() || !password) {
      setError("Please enter both email and password.");
      return;
    }

    setSubmitting(true);
    try {
      await login({ email: email.trim(), password });
      navigate(redirectTo, { replace: true });
    } catch (err) {
      setError(err.response?.data?.error || "Login failed. Please check your credentials.");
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
            <h1>Sign in to Traceora</h1>
            <p>Access your cloud projects, multi-file workspaces, and execution traces.</p>
          </div>

          {error && <div className="authAlert error" role="alert">{error}</div>}

          <div className="authField">
            <label htmlFor="login-email">Email</label>
            <input
              id="login-email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="developer@example.com"
              required
            />
          </div>

          <div className="authField">
            <div className="authLabelRow">
              <label htmlFor="login-password">Password</label>
              <Link to="/forgot-password" className="authInlineLink">
                Forgot password?
              </Link>
            </div>
            <div className="passwordInputWrap">
              <input
                id="login-password"
                type={showPassword ? "text" : "password"}
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter your password"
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
          </div>

          <button type="submit" className="authPrimaryBtn" disabled={submitting}>
            <LogIn size={15} />
            <span>{submitting ? "Signing in..." : "Sign In"}</span>
          </button>

          <p className="authFooterText">
            New to Traceora?{" "}
            <Link to="/signup" className="authInlineLink">
              Create an account
            </Link>
          </p>
        </form>
      </main>
    </div>
  );
}

export default Login;

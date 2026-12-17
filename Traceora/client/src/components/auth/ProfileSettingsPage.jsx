import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Code2, Sun, Moon, Shield, LogOut, ArrowLeft, Save, KeyRound } from "lucide-react";
import { useAuth } from "../../context/authContextDef";

function ProfileSettingsPage() {
  const { user, theme, toggleTheme, updateProfile, changePassword, logoutAll } = useAuth();
  const navigate = useNavigate();

  const [username, setUsername] = useState(user?.username || "");
  const [fullName, setFullName] = useState(user?.profile?.fullName || "");
  const [bio, setBio] = useState(user?.profile?.bio || "");
  const [avatarColor, setAvatarColor] = useState(user?.profile?.avatarColor || "#007acc");

  const [profileMsg, setProfileMsg] = useState("");
  const [profileErr, setProfileErr] = useState("");
  const [savingProfile, setSavingProfile] = useState(false);

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmNewPassword, setConfirmNewPassword] = useState("");
  const [pwMsg, setPwMsg] = useState("");
  const [pwErr, setPwErr] = useState("");
  const [savingPw, setSavingPw] = useState(false);

  async function handleSaveProfile(e) {
    e.preventDefault();
    setProfileMsg("");
    setProfileErr("");
    setSavingProfile(true);
    try {
      await updateProfile({ username, fullName, bio, avatarColor });
      setProfileMsg("Profile updated.");
    } catch (err) {
      setProfileErr(err.response?.data?.error || "Could not update profile.");
    } finally {
      setSavingProfile(false);
    }
  }

  async function handleChangePassword(e) {
    e.preventDefault();
    setPwMsg("");
    setPwErr("");
    setSavingPw(true);
    try {
      const res = await changePassword({ currentPassword, newPassword, confirmNewPassword });
      setPwMsg(res.message || "Password updated.");
      setCurrentPassword("");
      setNewPassword("");
      setConfirmNewPassword("");
    } catch (err) {
      setPwErr(err.response?.data?.error || "Password update failed.");
    } finally {
      setSavingPw(false);
    }
  }

  async function handleLogoutAll() {
    await logoutAll();
    navigate("/login", { replace: true });
  }

  return (
    <div className="dashPageShell" data-theme={theme}>
      <header className="topNavBar">
        <div className="navLeft">
          <Link to="/dashboard" className="ideBrand authBrandLink">
            <span className="brandMark"><Code2 size={15} /></span>
            <strong>Traceora</strong>
          </Link>
          <span className="navDivider">/</span>
          <span className="workspaceChip">Account &amp; Security Settings</span>
        </div>

        <div className="navRight">
          <Link to="/dashboard" className="actionBtn">
            <ArrowLeft size={14} /> Dashboard
          </Link>
          <button type="button" className="navIconBtn" onClick={toggleTheme} aria-label="Toggle theme">
            {theme === "dark" ? <Sun size={15} /> : <Moon size={15} />}
          </button>
        </div>
      </header>

      <main className="profileContainer">
        <section className="profileCard">
          <h2>Profile Information</h2>
          <p className="profileSub">
            Signed in as <strong>{user?.email}</strong> · Account status:{" "}
            <span className="statusPillOk">{user?.accountStatus || "active"}</span> · Email verified:{" "}
            <span>{user?.emailVerified ? "Yes" : "Not verified (SMTP optional locally)"}</span>
          </p>

          {profileErr && <div className="authAlert error">{profileErr}</div>}
          {profileMsg && <div className="authAlert success">{profileMsg}</div>}

          <form onSubmit={handleSaveProfile} className="profileForm">
            <div className="authField">
              <label htmlFor="prof-username">Username</label>
              <input
                id="prof-username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                required
              />
            </div>

            <div className="authField">
              <label htmlFor="prof-fullname">Full Name</label>
              <input
                id="prof-fullname"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
              />
            </div>

            <div className="authField">
              <label htmlFor="prof-bio">Bio</label>
              <textarea
                id="prof-bio"
                rows={3}
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                placeholder="Algorithms, data structures, languages..."
              />
            </div>

            <div className="authField">
              <label htmlFor="prof-color">Avatar Accent Color</label>
              <input
                id="prof-color"
                type="color"
                value={avatarColor}
                onChange={(e) => setAvatarColor(e.target.value)}
                style={{ width: 56, height: 34, padding: 2 }}
              />
            </div>

            <button type="submit" className="authPrimaryBtn" disabled={savingProfile}>
              <Save size={14} />
              <span>{savingProfile ? "Saving..." : "Save Profile"}</span>
            </button>
          </form>
        </section>

        <section className="profileCard">
          <h2><KeyRound size={16} /> Change Password</h2>
          {pwErr && <div className="authAlert error">{pwErr}</div>}
          {pwMsg && <div className="authAlert success">{pwMsg}</div>}

          <form onSubmit={handleChangePassword} className="profileForm">
            <div className="authField">
              <label htmlFor="cur-pw">Current Password</label>
              <input
                id="cur-pw"
                type="password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                required
              />
            </div>
            <div className="authField">
              <label htmlFor="new-pw">New Password</label>
              <input
                id="new-pw"
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                required
              />
            </div>
            <div className="authField">
              <label htmlFor="conf-pw">Confirm New Password</label>
              <input
                id="conf-pw"
                type="password"
                value={confirmNewPassword}
                onChange={(e) => setConfirmNewPassword(e.target.value)}
                required
              />
            </div>
            <button type="submit" className="authPrimaryBtn" disabled={savingPw}>
              {savingPw ? "Updating..." : "Update Password"}
            </button>
          </form>
        </section>

        <section className="profileCard dangerZone">
          <h2><Shield size={16} /> Active Sessions</h2>
          <p className="profileSub">
            Invalidate all active sessions across every browser or device using token versioning.
          </p>
          <button type="button" className="dangerActionBtn" onClick={handleLogoutAll}>
            <LogOut size={14} />
            <span>Sign Out From All Sessions</span>
          </button>
        </section>
      </main>
    </div>
  );
}

export default ProfileSettingsPage;

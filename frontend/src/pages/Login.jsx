import { useState } from "react";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../auth";
import { IS_CORBEL_DEMO_MODE } from "../api";

export default function Login() {
  const auth = useAuth();
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [showCode, setShowCode] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();

  if (!auth.loading && auth.authenticated) return <Navigate to={location.state?.from || "/"} replace />;

  async function submit(e) {
    e.preventDefault();
    setBusy(true); setError("");
    try {
      await auth.login(code);
      navigate(location.state?.from || "/", { replace: true });
    } catch (err) {
      setError(err.message || "เข้าสู่ระบบไม่สำเร็จ");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="login-screen">
      <form className="login-card" onSubmit={submit}>
        <div className="login-brand">
          <img className="login-logo-image" src="/apple-touch-icon.png" alt="PartsFlow" />
          <div className="login-name">PartsFlow</div>
          <div className="login-subtitle">Spare Parts & Purchasing Management</div>
        </div>
        <label className="field login-credential-field">
          <span>รหัสเข้าสู่ระบบ</span>
          <div className="login-credential-input">
            <input autoFocus type={showCode ? "text" : "password"} autoComplete="current-password" value={code} onChange={(e) => setCode(e.target.value)} placeholder="กรอกรหัสเข้าสู่ระบบ" />
            <button type="button" className="credential-visibility" onClick={() => setShowCode((value) => !value)} aria-label={showCode ? "ซ่อนรหัส" : "แสดงรหัส"} title={showCode ? "ซ่อนรหัส" : "แสดงรหัส"}>{showCode ? "ซ่อน" : "แสดง"}</button>
          </div>
        </label>
        {error && <div className="alert error">{error}</div>}
        <button className="btn primary full" disabled={busy}>{busy ? "กำลังเข้าสู่ระบบ..." : "Login"}</button>
        <p className="login-note">{IS_CORBEL_DEMO_MODE ? "บัญชีทดสอบสำหรับ Preview: DEMO" : "กรอกรหัสเข้าสู่ระบบของคุณ"}</p>
      </form>
    </div>
  );
}

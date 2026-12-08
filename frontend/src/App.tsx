import type { ReactNode } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import Layout from "./components/Layout";
import { CONSOLE_ROLES, useAuth } from "./lib/auth";
import type { Role } from "./lib/types";
import Audit from "./pages/console/Audit";
import Diagnostics from "./pages/console/Diagnostics";
import { AudioEvidence, CameraEvidence, EvidenceRepository } from "./pages/console/EvidencePages";
import Investigations from "./pages/console/Investigations";
import Locations from "./pages/console/Locations";
import Login from "./pages/console/Login";
import Overview from "./pages/console/Overview";
import Sessions from "./pages/console/Sessions";
import Settings from "./pages/console/Settings";
import Portal from "./pages/portal/Portal";

function Guard({ roles, children }: { roles?: readonly Role[]; children: ReactNode }) {
  const { user, loading, hasRole } = useAuth();
  if (loading) return <div className="p-8 text-slate-500">Loading…</div>;
  if (!user) return <Navigate to="/login" replace />;
  if (roles && !hasRole(...roles)) return <p className="p-8 text-slate-400">Your role does not have access to this page.</p>;
  return <>{children}</>;
}

const c = (el: ReactNode) => <Guard roles={CONSOLE_ROLES}>{el}</Guard>;

export default function App() {
  return (
    <Routes>
      <Route path="/portal/:sessionId" element={<Portal />} />
      <Route path="/login" element={<Login />} />
      <Route element={<Guard><Layout /></Guard>}>
        <Route index element={<Overview />} />
        <Route path="investigations" element={c(<Investigations />)} />
        <Route path="sessions" element={c(<Sessions />)} />
        <Route path="locations" element={c(<Locations />)} />
        <Route path="audio" element={c(<AudioEvidence />)} />
        <Route path="camera" element={c(<CameraEvidence />)} />
        <Route path="diagnostics" element={c(<Diagnostics />)} />
        <Route path="evidence" element={c(<EvidenceRepository />)} />
        <Route path="audit" element={<Audit />} />
        <Route path="settings" element={<Settings />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

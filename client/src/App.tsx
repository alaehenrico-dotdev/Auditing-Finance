import { Suspense, lazy } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { AuthProvider, useAuth } from "./auth";
import { DialogProvider } from "./Dialogs";
import { ToastProvider } from "./Toaster";
import { UpdateNotice } from "./UpdateNotice";
import { AdminHome } from "./pages/AdminHome";
import { EncoderHome } from "./pages/EncoderHome";
import { ChangePassword } from "./pages/ChangePassword";
import { Login } from "./pages/Login";
import { Shell } from "./pages/Shell";
import { PageLoader, TopProgress } from "./Loader";

// Loaded when first opened, so signing in (and the phone's receipt page) does not download every screen.
// Their styles stay in the first load (main.tsx): some of them are shared.
const AdminDashboard = lazy(() => import("./pages/AdminDashboard").then((m) => ({ default: m.AdminDashboard })));
const Exports = lazy(() => import("./pages/Exports").then((m) => ({ default: m.Exports })));
const Monitoring = lazy(() => import("./pages/Monitoring").then((m) => ({ default: m.Monitoring })));
const AuditLog = lazy(() => import("./pages/AuditLog").then((m) => ({ default: m.AuditLog })));
const SlipPrint = lazy(() => import("./pages/SlipPrint").then((m) => ({ default: m.SlipPrint })));
const Slips = lazy(() => import("./pages/Slips").then((m) => ({ default: m.Slips })));
const Reimbursements = lazy(() => import("./pages/Reimbursements").then((m) => ({ default: m.Reimbursements })));
const Forms = lazy(() => import("./pages/Forms").then((m) => ({ default: m.Forms })));
const FormPrint = lazy(() => import("./pages/FormPrint").then((m) => ({ default: m.FormPrint })));
const MobileCapture = lazy(() => import("./pages/MobileCapture").then((m) => ({ default: m.MobileCapture })));
const SheetPage = lazy(() => import("./pages/SheetPage").then((m) => ({ default: m.SheetPage })));

/** "/" sends each person to their own home. */
function Home() {
  const { user, loading } = useAuth();
  if (loading) return <PageLoader />;
  if (!user) return <Navigate to="/login" replace />;
  return <Navigate to={user.role === "ADMIN" ? "/admin" : "/reports"} replace />;
}

/** A person on a temporary password sees only the change-password screen until they set their own. */
function AppRoutes() {
  const { user } = useAuth();
  if (user?.mustChangePassword) return <ChangePassword />;
  return (
        <Suspense fallback={<PageLoader />}>
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route path="/" element={<Home />} />
          <Route path="/slips/print/:id" element={<SlipPrint />} />
          <Route path="/forms/print/:copies" element={<FormPrint />} />
          <Route path="/m/upload/:token" element={<MobileCapture />} />
          <Route element={<Shell role="ENCODER" />}>
            <Route path="/reports" element={<EncoderHome />} />
            <Route path="/reports/:id" element={<SheetPage />} />
            <Route path="/slips" element={<Slips canGenerate />} />
            <Route path="/forms" element={<Forms />} />
            <Route path="/reimbursements" element={<Reimbursements />} />
          </Route>
          <Route element={<Shell role="ADMIN" />}>
            <Route path="/admin" element={<AdminHome />} />
            <Route path="/admin/dashboard" element={<AdminDashboard />} />
            <Route path="/admin/monitoring" element={<Monitoring />} />
            <Route path="/admin/exports" element={<Exports />} />
            <Route path="/admin/audit" element={<AuditLog />} />
            <Route path="/admin/reports/:id" element={<SheetPage />} />
            <Route path="/admin/slips" element={<Slips canGenerate={false} />} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
        </Suspense>
  );
}

export function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <ToastProvider>
        <DialogProvider>
        <TopProgress />
        <UpdateNotice />
        <AppRoutes />
        </DialogProvider>
        </ToastProvider>
      </AuthProvider>
    </BrowserRouter>
  );
}

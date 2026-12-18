import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { AuthProvider, useAuth } from "./auth";
import { DialogProvider } from "./Dialogs";
import { ToastProvider } from "./Toaster";
import { UpdateNotice } from "./UpdateNotice";
import { AdminHome } from "./pages/AdminHome";
import { AdminDashboard } from "./pages/AdminDashboard";
import { Exports } from "./pages/Exports";
import { Monitoring } from "./pages/Monitoring";
import { AuditLog } from "./pages/AuditLog";
import { EncoderHome } from "./pages/EncoderHome";
import { ChangePassword } from "./pages/ChangePassword";
import { Login } from "./pages/Login";
import { Shell } from "./pages/Shell";
import { SlipPrint } from "./pages/SlipPrint";
import { Slips } from "./pages/Slips";
import { Reimbursements } from "./pages/Reimbursements";
import { Forms } from "./pages/Forms";
import { FormPrint } from "./pages/FormPrint";
import { MobileCapture } from "./pages/MobileCapture";
import { SheetPage } from "./pages/SheetPage";
import { PageLoader, TopProgress } from "./Loader";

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

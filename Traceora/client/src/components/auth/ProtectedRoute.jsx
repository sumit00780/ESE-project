import { Navigate, useLocation } from "react-router-dom";
import { useAuth } from "../../context/authContextDef";

function ProtectedRoute({ children }) {
  const { user, authLoading, theme } = useAuth();
  const location = useLocation();

  if (authLoading) {
    return (
      <div className="authPageShell" data-theme={theme}>
        <div className="authCenterWrap">
          <div className="authLoadingCard">Verifying session...</div>
        </div>
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  }

  return children;
}

export default ProtectedRoute;

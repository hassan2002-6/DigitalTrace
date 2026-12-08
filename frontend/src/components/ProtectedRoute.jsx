
import { Navigate, Outlet } from 'react-router-dom';
import { useAuth } from '../contexts/authContext';

function ProtectedRoute() {
    const { isAuthenticated, sessionExpired, legacySession } = useAuth();

    return isAuthenticated
        ? <Outlet />
        : <Navigate
            to="/login"
            replace
            state={{
                message: sessionExpired
                    ? 'Your session expired after 15 minutes of inactivity. Please sign in again.'
                    : legacySession
                        ? 'Please sign in again to start a new inactivity-tracked session.'
                        : 'Please sign in to access your dashboard.'
            }}
        />;
}

export default ProtectedRoute;

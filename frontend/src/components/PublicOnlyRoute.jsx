import { Navigate, Outlet } from 'react-router-dom';
import { useAuth } from '../contexts/authContext';

function PublicOnlyRoute() {
    const { isAuthenticated } = useAuth();

    return isAuthenticated
        ? <Navigate to="/dashboard" replace />
        : <Outlet />;
}

export default PublicOnlyRoute;

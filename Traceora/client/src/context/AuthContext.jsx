import { useState, useEffect, useCallback } from "react";
import apiClient, { setCsrfToken } from "../services/apiClient";
import { AuthContext } from "./authContextDef";

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [theme, setTheme] = useState(() => {
    try {
      return window.localStorage.getItem("traceora_theme") === "light" ? "light" : "dark";
    } catch {
      return "dark";
    }
  });

  const toggleTheme = useCallback(() => {
    setTheme((prev) => {
      const next = prev === "dark" ? "light" : "dark";
      try {
        window.localStorage.setItem("traceora_theme", next);
      } catch {
        // Ignore storage write errors
      }
      return next;
    });
  }, []);

  const refreshSession = useCallback(async () => {
    try {
      const { data } = await apiClient.get("/auth/me");
      setUser(data.user || null);
      setCsrfToken(data.csrfToken || "");
      return data.user || null;
    } catch {
      setUser(null);
      setCsrfToken("");
      return null;
    } finally {
      setAuthLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    apiClient
      .get("/auth/me")
      .then(({ data }) => {
        if (cancelled) return;
        setUser(data.user || null);
        setCsrfToken(data.csrfToken || "");
      })
      .catch(() => {
        if (cancelled) return;
        setUser(null);
        setCsrfToken("");
      })
      .finally(() => {
        if (!cancelled) setAuthLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const signup = async (payload) => {
    const { data } = await apiClient.post("/auth/signup", payload);
    setCsrfToken(data.csrfToken || "");
    setUser(data.user);
    return data.user;
  };

  const login = async (payload) => {
    const { data } = await apiClient.post("/auth/login", payload);
    setCsrfToken(data.csrfToken || "");
    setUser(data.user);
    return data.user;
  };

  const logout = async () => {
    try {
      await apiClient.post("/auth/logout");
    } finally {
      setCsrfToken("");
      setUser(null);
    }
  };

  const logoutAll = async () => {
    try {
      await apiClient.post("/auth/logout-all");
    } finally {
      setCsrfToken("");
      setUser(null);
    }
  };

  const updateProfile = async (payload) => {
    const { data } = await apiClient.patch("/auth/profile", payload);
    setUser(data.user);
    return data.user;
  };

  const changePassword = async (payload) => {
    const { data } = await apiClient.post("/auth/change-password", payload);
    if (data.csrfToken) setCsrfToken(data.csrfToken);
    return data;
  };

  const forgotPassword = async (email) => {
    const { data } = await apiClient.post("/auth/forgot-password", { email });
    return data;
  };

  const resetPassword = async (payload) => {
    const { data } = await apiClient.post("/auth/reset-password", payload);
    return data;
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        authLoading,
        theme,
        toggleTheme,
        refreshSession,
        signup,
        login,
        logout,
        logoutAll,
        updateProfile,
        changePassword,
        forgotPassword,
        resetPassword,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

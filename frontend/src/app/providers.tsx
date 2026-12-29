"use client";

import { LoginModal } from "@/components/auth/LoginModal";
import { PushNotificationsSync } from "@/components/PushNotificationsSync";
import { AuthProvider } from "@/context/AuthContext";
import { CartProvider } from "@/context/CartContext";
import { CategoriesProvider } from "@/context/CategoriesContext";
import { CurrencyProvider } from "@/context/CurrencyContext";
import { FavoritesProvider } from "@/context/FavoritesContext";
import { LoginModalProvider } from "@/context/LoginModalContext";
import { ThemeProvider } from "@/context/ThemeContext";
import { ToastProvider } from "@/context/ToastContext";

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <ThemeProvider>
      <AuthProvider>
        <PushNotificationsSync />
        <ToastProvider>
          <LoginModalProvider>
            <CurrencyProvider>
              <CategoriesProvider>
                <FavoritesProvider>
                  <CartProvider>
                    {children}
                    <LoginModal />
                  </CartProvider>
                </FavoritesProvider>
              </CategoriesProvider>
            </CurrencyProvider>
          </LoginModalProvider>
        </ToastProvider>
      </AuthProvider>
    </ThemeProvider>
  );
}

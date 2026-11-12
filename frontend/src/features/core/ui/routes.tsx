import { Alert, AlertDescription } from "./shadcn/alert.js";
import { CircleXIcon } from "lucide-react";
import { APP_NAME } from "@app/common/features/core/utils/app-name";
import { useMemo } from "react";
import { StickyNoteIcon } from "lucide-react";
import {
  Link,
  Navigate,
  Outlet,
  Route,
  Routes,
  useLocation,
  useMatch,
} from "react-router";
import { NoteEditPage } from "../../notes/ui/note-edit-page.js";
import { ComponentLibraryPage } from "../../component-library/ui/component-library-page.js";
import { NotesPage } from "../../notes/ui/notes-page.js";
import { AuthProvider, useAuth } from "../../auth/ui/auth-context.js";
import { SessionGate } from "../../auth/ui/session-gate.js";
import { LoginPage } from "../../auth/ui/login-page.js";
import { SignUpPage } from "../../auth/ui/sign-up-page.js";
import { AppLayout } from "./core/app-layout.js";
import { Button } from "./shadcn/button.js";
import {
  SidebarMenu,
  SidebarMenuItem,
  SidebarMenuButton,
  useSidebar,
} from "./shadcn/sidebar.js";
import { Page } from "./core/page.js";
import { PageHeader } from "./core/page-header.js";
import { ErrorBoundary } from "./error-boundary.js";
import { PageErrorFallback } from "./error-fallbacks.js";
import type { ProtectedPageContext } from "./signed-in-user.js";

function ProtectedLayout() {
  const { logic, state } = useAuth();
  const location = useLocation();
  // The session gate renders this layout only for a signed-in user.
  const pageContext = useMemo<ProtectedPageContext>(
    () => ({ user: { id: state.userId ?? "" }, authEvents: logic.events }),
    [state.userId, logic.events],
  );
  return (
    <AppLayout
      home="/"
      brand={APP_NAME}
      navLabel="Main navigation"
      nav={<NotesNavigation />}
      userName={state.userName}
      signingOut={state.signOutState === "running"}
      onSignOut={() => void logic.signOut()}
      notice={
        state.signOutError && (
          <Alert variant="destructive">
            <CircleXIcon aria-hidden="true" />
            <AlertDescription>{state.signOutError}</AlertDescription>
          </Alert>
        )
      }
    >
      {/* A page that fails leaves the header usable. Navigation clears the failure. */}
      <ErrorBoundary resetKey={location.key} Fallback={PageErrorFallback}>
        <Outlet context={pageContext} />
      </ErrorBoundary>
    </AppLayout>
  );
}

function NotesNavigation() {
  const notesMatch = useMatch({ path: "/notes", end: false });
  const { setOpenMobile } = useSidebar();
  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <SidebarMenuButton
          isActive={Boolean(notesMatch)}
          onClick={() => setOpenMobile(false)}
          render={
            <Link to="/notes" aria-current={notesMatch ? "page" : undefined} />
          }
        >
          <StickyNoteIcon aria-hidden="true" /> Notes
        </SidebarMenuButton>
      </SidebarMenuItem>
    </SidebarMenu>
  );
}

/** Router-agnostic composition: BrowserRouter in live, MemoryRouter in tests. */
export function AppRoutes() {
  return (
    <AuthProvider>
      <div className="app-shell">
        <Routes>
          <Route
            path="/login"
            element={
              <Page>
                <LoginPage />
              </Page>
            }
          />
          <Route
            path="/sign-up"
            element={
              <Page>
                <SignUpPage />
              </Page>
            }
          />
          <Route path="/components" element={<ComponentLibraryPage />} />
          <Route element={<SessionGate />}>
            <Route element={<ProtectedLayout />}>
              {/* The app has no start page of its own yet. */}
              <Route path="/" element={<Navigate to="/notes" replace />} />
              <Route path="/notes" element={<NotesPage />} />
              <Route path="/notes/:noteId" element={<NoteEditPage />} />
              <Route
                path="*"
                element={
                  <Page>
                    <PageHeader
                      title="Page not found"
                      actions={
                        <Button
                          variant="outline"
                          nativeButton={false}
                          render={({ role: _role, ...props }) => (
                            <Link {...props} to="/notes" />
                          )}
                        >
                          Go to your notes
                        </Button>
                      }
                    />
                  </Page>
                }
              />
            </Route>
          </Route>
        </Routes>
      </div>
    </AuthProvider>
  );
}

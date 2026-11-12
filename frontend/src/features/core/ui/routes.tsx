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
import { AppLayout } from "./components/app-layout.js";
import { Button } from "./shadcn/button.js";
import { Tabs, TabsList, TabsTrigger } from "./shadcn/tabs.js";
import { Page } from "./components/layout.js";
import { PageHeader } from "./components/page-header.js";
import { Notice } from "./components/text.js";
import { ErrorBoundary } from "./error-boundary.js";
import { PageErrorFallback } from "./error-fallbacks.js";
import type { ProtectedPageContext } from "./signed-in-user.js";

function ProtectedLayout() {
  const { logic, state } = useAuth();
  const location = useLocation();
  const notesMatch = useMatch({ path: "/notes", end: false });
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
      nav={
        <Tabs orientation="vertical" value={notesMatch ? "/notes" : null}>
          <TabsList role="presentation" className="w-full">
            <TabsTrigger
              value="/notes"
              nativeButton={false}
              aria-selected={undefined}
              render={({ role: _role, ...props }, { active }) => (
                <Link
                  {...props}
                  aria-current={active ? "page" : undefined}
                  to="/notes"
                />
              )}
            >
              <StickyNoteIcon /> Notes
            </TabsTrigger>
          </TabsList>
        </Tabs>
      }
      userName={state.userName}
      signingOut={state.signOutState === "running"}
      onSignOut={() => void logic.signOut()}
      notice={
        state.signOutError && <Notice tone="error">{state.signOutError}</Notice>
      }
    >
      {/* A page that fails leaves the header usable. Navigation clears the failure. */}
      <ErrorBoundary resetKey={location.key} Fallback={PageErrorFallback}>
        <Outlet context={pageContext} />
      </ErrorBoundary>
    </AppLayout>
  );
}

/** Router-agnostic composition: BrowserRouter in live, MemoryRouter in tests. */
export function AppRoutes() {
  return (
    <AuthProvider>
      <div className="app-shell">
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/sign-up" element={<SignUpPage />} />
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

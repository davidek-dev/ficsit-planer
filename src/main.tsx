import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter, RouterProvider } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import './styles/tokens.css';
import './styles/app.css';
import { applyTheme } from './lib/settings';
import { Layout } from './app/Layout';
import { Overview } from './pages/Overview';
import { PlannerPage } from './pages/Planner';
import { SyncPage } from './pages/Sync';
import { HostGuide } from './pages/HostGuide';
import { SettingsPage } from './pages/Settings';
import { NotFound } from './pages/NotFound';
import { FactoriesPage } from './pages/Factories';
import { RecipeBook } from './pages/RecipeBook';
import { WorldMap } from './pages/WorldMap';
import { BoardPage } from './pages/Board';
import { CalculatorPage } from './pages/Calculator';

applyTheme();
window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);

const queryClient = new QueryClient({ defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: true } } });

const router = createBrowserRouter([
  {
    path: '/',
    element: <Layout />,
    children: [
      { index: true, element: <Overview /> },
      { path: 'planer', element: <PlannerPage /> },
      { path: 'planer/:id', element: <PlannerPage /> },
      { path: 'fabriken', element: <FactoriesPage /> },
      { path: 'karte', element: <WorldMap /> },
      { path: 'aufgaben', element: <BoardPage /> },
      { path: 'rechner', element: <CalculatorPage /> },
      { path: 'rezepte', element: <RecipeBook /> },
      { path: 'sync', element: <SyncPage /> },
      { path: 'anleitung', element: <HostGuide /> },
      { path: 'einstellungen', element: <SettingsPage /> },
      { path: '*', element: <NotFound /> },
    ],
  },
]);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>,
);

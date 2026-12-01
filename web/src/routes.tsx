import { Route, Routes } from 'react-router';
import { Placeholder } from './screens/Placeholder';
import { RecipesScreen } from './screens/RecipesScreen';

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/" element={<RecipesScreen />} />
      <Route path="/add" element={<Placeholder title="Add recipe" />} />
      <Route path="/uploads" element={<Placeholder title="Uploads" />} />
      <Route path="/recipes/:id" element={<Placeholder title="Recipe" />} />
      <Route path="/recipes/:id/edit" element={<Placeholder title="Edit recipe" />} />
      <Route path="*" element={<Placeholder title="Not found" />} />
    </Routes>
  );
}

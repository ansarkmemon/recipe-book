import { Route, Routes } from 'react-router';
import { Placeholder } from './screens/Placeholder';
import { AddScreen } from './screens/AddScreen';
import { EditScreen } from './screens/EditScreen';
import { RecipeScreen } from './screens/RecipeScreen';
import { RecipesScreen } from './screens/RecipesScreen';
import { UploadsScreen } from './screens/UploadsScreen';

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/" element={<RecipesScreen />} />
      <Route path="/add" element={<AddScreen />} />
      <Route path="/uploads" element={<UploadsScreen />} />
      <Route path="/recipes/:id" element={<RecipeScreen />} />
      <Route path="/recipes/:id/edit" element={<EditScreen />} />
      <Route path="*" element={<Placeholder title="Not found" />} />
    </Routes>
  );
}

import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../api/client';
import { RecipeForm } from './Recipes';
import { DAY_NAMES, formatDate, specialLabel } from '../types';
import type { Recipe, ShoppingListSummary, Store, TodayMenu, WeekMenu } from '../types';

export default function DashboardPage() {
  const [pickingStore, setPickingStore] = useState(false);
  const [showingRecipe, setShowingRecipe] = useState<number | null>(null);
  const [showingWeek, setShowingWeek] = useState(false);
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const { data: lists = [] } = useQuery<ShoppingListSummary[]>({
    queryKey: ['lists'],
    queryFn: () => api('/shopping-lists'),
  });
  const { data: stores = [] } = useQuery<Store[]>({
    queryKey: ['stores'],
    queryFn: () => api('/stores'),
  });
  const { data: todayMenu } = useQuery<TodayMenu | null>({
    queryKey: ['today-menu'],
    queryFn: () => api('/shopping-lists/menu/today'),
  });
  const { data: weekMenu } = useQuery<WeekMenu | null>({
    queryKey: ['week-menu'],
    queryFn: () => api('/shopping-lists/menu/week'),
  });

  const createQuick = useMutation({
    mutationFn: (store_id: number) =>
      api('/shopping-lists', { method: 'POST', body: JSON.stringify({ type: 'quick', store_id }) }),
    onSuccess: (list: any) => {
      queryClient.invalidateQueries({ queryKey: ['lists'] });
      navigate(`/list/${list.id}`);
    },
  });

  const deleteList = useMutation({
    mutationFn: (id: number) => api(`/shopping-lists/${id}`, { method: 'DELETE' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['lists'] }),
  });

  const active = lists.filter((l) => !l.completed_at);
  const completed = lists.filter((l) => l.completed_at);

  return (
    <div className="space-y-6">
      {(todayMenu || weekMenu) && (
        <div
          onClick={todayMenu?.recipe_id ? () => setShowingRecipe(todayMenu.recipe_id) : undefined}
          className={`bg-gradient-to-r from-emerald-600 to-emerald-500 text-white rounded-2xl shadow p-4 ${
            todayMenu?.recipe_id ? 'cursor-pointer hover:from-emerald-700 hover:to-emerald-600' : ''
          }`}
        >
          <div className="flex items-start justify-between gap-3">
            <p className="text-xs uppercase tracking-wide text-emerald-100">
              Vanavond · {DAY_NAMES[new Date().getDay()]}
            </p>
            {weekMenu && (
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  setShowingWeek(true);
                }}
                className="text-xs font-medium bg-white/20 hover:bg-white/30 rounded-full px-3 py-1 -mt-1 whitespace-nowrap"
              >
                📅 Weekmenu
              </button>
            )}
          </div>
          <p className="text-lg font-bold mt-0.5">
            {!todayMenu
              ? 'Niets gepland'
              : todayMenu.special
                ? specialLabel(todayMenu.special)
                : `🍽️ ${todayMenu.recipe_name}`}
          </p>
          {todayMenu?.description && (
            <p className="text-sm text-emerald-50 mt-1 line-clamp-2">{todayMenu.description}</p>
          )}
        </div>
      )}
      {showingWeek && weekMenu && (
        <WeekMenuModal
          menu={weekMenu}
          onClose={() => setShowingWeek(false)}
          onRecipe={(id) => {
            setShowingWeek(false);
            setShowingRecipe(id);
          }}
        />
      )}
      {showingRecipe !== null && (
        <RecipeModal recipeId={showingRecipe} onClose={() => setShowingRecipe(null)} />
      )}
      <div className="grid grid-cols-2 gap-3">
        <Link
          to="/weekly/new"
          className="bg-emerald-600 text-white rounded-2xl p-5 text-center font-medium hover:bg-emerald-700 shadow"
        >
          <div className="text-2xl mb-1">📅</div>
          Nieuwe weeklijst
        </Link>
        <button
          onClick={() => setPickingStore(!pickingStore)}
          className="bg-white border-2 border-emerald-600 text-emerald-700 rounded-2xl p-5 text-center font-medium hover:bg-emerald-50 shadow"
        >
          <div className="text-2xl mb-1">⚡</div>
          Snelle lijst
        </button>
      </div>

      {pickingStore && (
        <div className="bg-white rounded-xl shadow p-4">
          <p className="text-sm font-medium mb-2">Voor welke winkel?</p>
          {stores.length === 0 ? (
            <p className="text-sm text-stone-500">
              Nog geen winkels. <Link to="/stores" className="text-emerald-700 underline">Voeg eerst een winkel toe</Link>.
            </p>
          ) : (
            <div className="flex gap-2 flex-wrap">
              {stores.map((s) => (
                <button
                  key={s.id}
                  onClick={() => createQuick.mutate(s.id)}
                  disabled={createQuick.isPending}
                  className="px-4 py-2 bg-stone-100 rounded-lg text-sm hover:bg-emerald-100 disabled:opacity-50"
                >
                  {s.name}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      <section>
        <h2 className="font-semibold text-stone-700 mb-2">Actieve lijsten</h2>
        {active.length === 0 && <p className="text-sm text-stone-500">Geen actieve lijsten.</p>}
        <div className="space-y-2">
          {active.map((list) => (
            <Link
              key={list.id}
              to={`/list/${list.id}`}
              className="block bg-white rounded-xl shadow p-4 hover:shadow-md"
            >
              <div className="flex items-center justify-between">
                <div>
                  <span className="font-medium">
                    {list.type === 'weekly' ? '📅 Weeklijst' : '⚡ Snelle lijst'}
                  </span>
                  <span className="text-stone-500 text-sm ml-2">
                    {list.store_name} · {formatDate(list.shopping_date)}
                  </span>
                </div>
                <span className="text-sm text-stone-500">
                  {list.checked_count}/{list.item_count}
                </span>
              </div>
              <div className="mt-2 h-1.5 bg-stone-100 rounded-full overflow-hidden">
                <div
                  className="h-full bg-emerald-500 rounded-full"
                  style={{
                    width: `${list.item_count > 0 ? (100 * list.checked_count) / list.item_count : 0}%`,
                  }}
                />
              </div>
            </Link>
          ))}
        </div>
      </section>

      {completed.length > 0 && (
        <section>
          <h2 className="font-semibold text-stone-700 mb-2">Afgerond</h2>
          <div className="space-y-2">
            {completed.slice(0, 10).map((list) => (
              <div key={list.id} className="bg-white/60 rounded-xl p-3 flex items-center justify-between text-sm">
                <Link to={`/list/${list.id}`} className="text-stone-600">
                  {list.type === 'weekly' ? '📅' : '⚡'} {list.store_name} — {formatDate(list.shopping_date)}
                </Link>
                <button
                  onClick={() => deleteList.mutate(list.id)}
                  className="text-stone-400 hover:text-red-600"
                  title="Verwijderen"
                >
                  ✕
                </button>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

function RecipeModal({ recipeId, onClose }: { recipeId: number; onClose: () => void }) {
  const { data: recipes, isLoading } = useQuery<Recipe[]>({ queryKey: ['recipes'], queryFn: () => api('/recipes') });
  const recipe = recipes?.find((r) => r.id === recipeId);
  const [editing, setEditing] = useState(false);

  if (editing && recipe) {
    return (
      <div className="fixed inset-0 bg-black/40 flex items-center justify-center p-4 z-30" onClick={onClose}>
        <div className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-xl" onClick={(e) => e.stopPropagation()}>
          <RecipeForm recipe={recipe} onClose={() => setEditing(false)} />
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 bg-black/40 flex items-center justify-center p-4 z-30" onClick={onClose}>
      <div
        className="bg-white rounded-2xl shadow-lg p-5 w-full max-w-lg space-y-3 max-h-[90vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        {isLoading && <p className="text-sm text-stone-500">Laden...</p>}
        {!isLoading && !recipe && <p className="text-sm text-stone-500">Recept niet gevonden.</p>}
        {recipe && (
          <>
            <h2 className="font-bold text-lg">🍽️ {recipe.name}</h2>
            {recipe.source_url && (
              <a
                href={recipe.source_url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-block text-sm text-emerald-700 underline decoration-dotted"
              >
                Bekijk het originele recept ↗
              </a>
            )}
            {recipe.description && (
              <p className="text-sm text-stone-600 whitespace-pre-line">{recipe.description}</p>
            )}
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wide text-stone-500 mb-1.5">Ingrediënten</h3>
              <div className="flex flex-wrap gap-1.5">
                {recipe.products.map((p) => (
                  <span
                    key={p.id}
                    className={`text-xs px-2 py-1 rounded-full ${
                      p.optional ? 'bg-amber-50 text-amber-700' : 'bg-stone-100'
                    }`}
                  >
                    {p.quantity >= 2 ? `${p.quantity}× ` : ''}
                    {p.name}
                    {p.optional ? ' (soms)' : ''}
                  </span>
                ))}
                {recipe.products.length === 0 && <span className="text-xs text-stone-400">Geen producten</span>}
              </div>
            </div>
          </>
        )}
        <div className="flex justify-end gap-2 pt-1">
          {recipe && (
            <button
              onClick={() => setEditing(true)}
              className="px-4 py-2 text-sm text-emerald-700 font-medium"
            >
              ✏️ Bewerken
            </button>
          )}
          <button onClick={onClose} className="px-4 py-2 text-sm text-stone-600">
            Sluiten
          </button>
        </div>
      </div>
    </div>
  );
}

// The planned meals of this week, starting from the shopping day; today is highlighted.
function WeekMenuModal({
  menu,
  onClose,
  onRecipe,
}: {
  menu: WeekMenu;
  onClose: () => void;
  onRecipe: (id: number) => void;
}) {
  const start = new Date(menu.shopping_date).getDay();
  const today = new Date().getDay();
  const byDay = new Map(menu.days.map((d) => [d.day_of_week, d]));
  const order = Array.from({ length: 7 }, (_, i) => (start + i) % 7);

  return (
    <div className="fixed inset-0 bg-black/40 flex items-center justify-center p-4 z-30" onClick={onClose}>
      <div
        className="bg-white rounded-2xl shadow-lg p-5 w-full max-w-md space-y-3 max-h-[90vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 className="font-bold text-lg">📅 Weekmenu</h2>
        <div className="divide-y divide-stone-100">
          {order.map((day) => {
            const d = byDay.get(day);
            const isToday = day === today;
            return (
              <div
                key={day}
                className={`flex items-center gap-3 py-2 px-2 rounded-lg ${isToday ? 'bg-emerald-50' : ''}`}
              >
                <span className={`w-24 text-sm ${isToday ? 'font-bold text-emerald-700' : 'font-medium'}`}>
                  {DAY_NAMES[day]}
                </span>
                {d?.recipe_id ? (
                  <button
                    onClick={() => onRecipe(d.recipe_id!)}
                    className="flex-1 text-left text-sm text-emerald-700 hover:underline"
                  >
                    🍽️ {d.recipe_name}
                  </button>
                ) : d?.special ? (
                  <span className="flex-1 text-sm">{specialLabel(d.special)}</span>
                ) : (
                  <span className="flex-1 text-sm text-stone-400">—</span>
                )}
              </div>
            );
          })}
        </div>
        <div className="flex justify-between items-center pt-1">
          <Link to={`/list/${menu.list_id}`} className="text-sm text-emerald-700 underline decoration-dotted">
            Naar de lijst
          </Link>
          <button onClick={onClose} className="px-4 py-2 text-sm text-stone-600">
            Sluiten
          </button>
        </div>
      </div>
    </div>
  );
}

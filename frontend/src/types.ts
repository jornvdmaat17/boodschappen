export interface Category {
  id: number;
  name: string;
}

export interface Product {
  id: number;
  name: string;
  category_id: number | null;
  category_name?: string | null;
}

export interface Store {
  id: number;
  name: string;
}

export interface StoreCategory {
  category_id: number;
  order_position: number;
  name: string;
}

export interface RecipeProduct extends Product {
  quantity: number;
  optional: boolean;
}

export interface Recipe {
  id: number;
  name: string;
  source_url: string | null;
  description: string | null;
  products: RecipeProduct[];
}

export interface RecurringItem {
  id: number;
  product_id: number;
  product_name: string;
  frequency: string;
  quantity: number;
  active: boolean;
}

export interface ShoppingListSummary {
  id: number;
  store_id: number;
  store_name: string;
  type: 'weekly' | 'quick';
  shopping_date: string;
  created_at: string;
  completed_at: string | null;
  item_count: number;
  checked_count: number;
}

export interface ListItem {
  id: number;
  product_id: number;
  product_name: string;
  checked: boolean;
  quantity: number;
  source: 'manual' | 'auto';
  category_id: number | null;
  category_name: string | null;
  order_position: number | null;
}

export interface MealPlanDay {
  day_of_week: number;
  recipe_id: number | null;
  special: string | null;
  recipe_name: string | null;
}

export interface TodayMenu {
  recipe_id: number | null;
  special: string | null;
  recipe_name: string | null;
  description: string | null;
}

export interface RecipeStat {
  recipe_id: number;
  times: number;
  last_planned: string | null;
}

export interface WeekMenu {
  list_id: number;
  shopping_date: string;
  days: MealPlanDay[];
}

export const SPECIAL_DAYS = [
  { value: 'uit_eten', label: '🍴 Uit eten' },
  { value: 'jorn', label: '👤 Jorn alleen' },
  { value: 'noor', label: '👤 Noor alleen' },
];

export function specialLabel(value: string): string {
  return SPECIAL_DAYS.find((s) => s.value === value)?.label ?? value;
}

export interface ShoppingListDetail extends ShoppingListSummary {
  items: ListItem[];
  meal_plan: MealPlanDay[] | null;
}

export const DAY_NAMES = ['Zondag', 'Maandag', 'Dinsdag', 'Woensdag', 'Donderdag', 'Vrijdag', 'Zaterdag'];

export function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString('nl-NL', { weekday: 'short', day: 'numeric', month: 'short' });
}

export const FREQUENCIES = [
  { value: 'weekly', label: 'Wekelijks' },
  { value: 'bi-weekly', label: 'Om de week' },
  { value: 'monthly', label: 'Maandelijks' },
];

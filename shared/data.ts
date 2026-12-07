// Static game content: ingredients, recipes and the recurring customers.

export const INGREDIENT_IDS = ['strawberry', 'mango', 'banana', 'pineapple', 'coconut', 'ice'] as const;
export type IngredientId = (typeof INGREDIENT_IDS)[number];

export interface Ingredient {
  id: IngredientId;
  name: string;
  /** Tile colour, always shown together with the ingredient picture. */
  color: string;
  key: string; // keyboard shortcut
}

export const INGREDIENTS: Record<IngredientId, Ingredient> = {
  strawberry: { id: 'strawberry', name: 'Strawberry', color: '#ff5a7a', key: '1' },
  mango: { id: 'mango', name: 'Mango', color: '#ffb02e', key: '2' },
  banana: { id: 'banana', name: 'Banana', color: '#ffe066', key: '3' },
  pineapple: { id: 'pineapple', name: 'Pineapple', color: '#f9d142', key: '4' },
  coconut: { id: 'coconut', name: 'Coconut Milk', color: '#f4ead8', key: '5' },
  ice: { id: 'ice', name: 'Ice', color: '#a8e6ff', key: '6' },
};

export type RecipeId =
  | 'berry-mango-splash'
  | 'strawberry-sunrise'
  | 'mango-tango'
  | 'banana-breeze'
  | 'pina-cooler'
  | 'coco-berry-cloud';

export interface Recipe {
  id: RecipeId;
  name: string;
  ingredients: IngredientId[];
  tip: number;
  /** Drink colour in the cup. */
  color: string;
}

export const RECIPES: Record<RecipeId, Recipe> = {
  'berry-mango-splash': {
    id: 'berry-mango-splash',
    name: 'Berry Mango Splash',
    ingredients: ['strawberry', 'mango'],
    tip: 5,
    color: '#ff7a59',
  },
  'strawberry-sunrise': {
    id: 'strawberry-sunrise',
    name: 'Strawberry Sunrise',
    ingredients: ['strawberry', 'banana', 'ice'],
    tip: 7,
    color: '#ff5f8f',
  },
  'mango-tango': {
    id: 'mango-tango',
    name: 'Mango Tango',
    ingredients: ['mango', 'pineapple', 'ice'],
    tip: 7,
    color: '#ffa630',
  },
  'banana-breeze': {
    id: 'banana-breeze',
    name: 'Banana Breeze',
    ingredients: ['banana', 'coconut'],
    tip: 5,
    color: '#ffe38a',
  },
  'pina-cooler': {
    id: 'pina-cooler',
    name: 'Piña Cooler',
    ingredients: ['pineapple', 'coconut', 'ice'],
    tip: 7,
    color: '#ffe9a8',
  },
  'coco-berry-cloud': {
    id: 'coco-berry-cloud',
    name: 'Coco Berry Cloud',
    ingredients: ['strawberry', 'coconut', 'banana'],
    tip: 8,
    color: '#ffb3c8',
  },
};

export const RECIPE_IDS = Object.keys(RECIPES) as RecipeId[];
/** The guided first order uses the simplest two-ingredient drink. */
export const GUIDED_RECIPE: RecipeId = 'berry-mango-splash';

export type CustomerId = 'dottie' | 'shelly' | 'bunbun';

export interface Customer {
  id: CustomerId;
  name: string;
  species: string;
  color: string;
  thanks: string;
}

export const CUSTOMERS: Record<CustomerId, Customer> = {
  dottie: { id: 'dottie', name: 'Dottie', species: 'duck', color: '#ffd23f', thanks: 'Quack-tastic!' },
  shelly: { id: 'shelly', name: 'Shelly', species: 'turtle', color: '#8bc34a', thanks: 'Shell-ebration!' },
  bunbun: { id: 'bunbun', name: 'Bun-Bun', species: 'bunny', color: '#ffc6d9', thanks: 'Hop-hop hooray!' },
};

export const CUSTOMER_IDS = Object.keys(CUSTOMERS) as CustomerId[];

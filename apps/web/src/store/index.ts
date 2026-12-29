import { configureStore, createSlice, type PayloadAction } from '@reduxjs/toolkit';
import { FLUSH, PAUSE, PERSIST, PURGE, REGISTER, REHYDRATE, persistReducer } from 'redux-persist';
import { useDispatch, useSelector } from 'react-redux';
import { panelApi, type QueryParams } from './data';
import { readTheme, themeCookie, themeAge, type Theme } from '../lib/theme';

const preferences = createSlice({
  name: 'preferences',
  initialState: { theme: 'light' as Theme },
  reducers: {
    setTheme(state, action: PayloadAction<Theme>) {
      state.theme = action.payload;
    },
  },
});
export const { setTheme } = preferences.actions;
// One small, validated preference is shared with the HTML-only entry page and SSR.
// Never serialize the store, a search string, session data or API records to disk.
const themeStorage = {
  async getItem() {
    const value = document.cookie
      .split('; ')
      .find((s) => s.startsWith(themeCookie + '='))
      ?.split('=')[1];
    return value ? JSON.stringify({ theme: JSON.stringify(readTheme(value)) }) : null;
  },
  async setItem(_: string, encoded: string) {
    const value = readTheme(JSON.parse(JSON.parse(encoded).theme));
    document.cookie =
      themeCookie +
      '=' +
      value +
      '; Path=/; Max-Age=' +
      themeAge +
      '; SameSite=Lax' +
      (location.protocol === 'https:' ? '; Secure' : '');
  },
  async removeItem() {
    document.cookie = themeCookie + '=; Path=/; Max-Age=0; SameSite=Lax';
  },
};
const lists = createSlice({
  name: 'lists',
  initialState: {} as Record<string, QueryParams>,
  reducers: {
    removeList(state, { payload }: PayloadAction<string>) {
      delete state[payload];
    },
    setList(state, { payload }: { payload: { key: string; params: QueryParams } }) {
      state[payload.key] = payload.params;
    },
  },
  extraReducers: (builder) => {
    builder.addCase(panelApi.util.resetApiState, () => ({}));
  },
});
export const { removeList, setList } = lists.actions;
export function makeStore(theme: Theme = 'light') {
  const preferenceReducer = persistReducer(
    { key: 'zfr-ui', version: 1, storage: themeStorage, whitelist: ['theme'] },
    (state: { theme: Theme } | undefined, action: Parameters<typeof preferences.reducer>[1]) =>
      preferences.reducer(state ?? { theme }, action),
  );
  return configureStore({
    reducer: {
      preferences: preferenceReducer,
      lists: lists.reducer,
      [panelApi.reducerPath]: panelApi.reducer,
    },
    middleware: (getDefault) =>
      getDefault({
        serializableCheck: { ignoredActions: [FLUSH, PAUSE, PERSIST, PURGE, REGISTER, REHYDRATE] },
      }).concat(panelApi.middleware),
    devTools: process.env.NODE_ENV === 'development',
  });
}
export type Store = ReturnType<typeof makeStore>;
export type RootState = ReturnType<Store['getState']>;
export const useAppDispatch = useDispatch.withTypes<Store['dispatch']>();
export const useAppSelector = useSelector.withTypes<RootState>();

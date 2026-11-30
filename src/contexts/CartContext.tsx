import { createContext, useContext, useState, useCallback, useEffect, useRef, type ReactNode } from "react";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";
import { playAddToCartSound } from "@/lib/sound";
import {
  type CartItem,
  addLine,
  removeLine,
  updateLineQuantity,
  serializeCart,
  deserializeCart,
  applyRevalidation,
  isUuid,
  type RevalidationRow,
} from "@/lib/cart";

export type { CartItem } from "@/lib/cart";

const STORAGE_KEY = "pb_cart_v2";

/**
 * The shape accepted by `addItem`. `id`/`dbProductId` are legacy/alias fields kept optional so the type stays
 * structurally compatible with older callers; a real `productId` (uuid) is required for the item to actually
 * be added (CLAUDE.md / phase-02-contract.md: never order a product without a real id).
 */
export interface AddItemInput {
  id?: number;
  productId?: string;
  dbProductId?: string;
  variantKey?: string | null;
  name: string;
  brand: string;
  image: string;
  color: string;
  size: string;
  price?: number;
}

interface CartContextType {
  items: CartItem[];
  addItem: (item: AddItemInput, quantity?: number) => void;
  removeItem: (lineId: string) => void;
  updateQuantity: (lineId: string, quantity: number) => void;
  clearCart: () => void;
  totalItems: number;
  isOpen: boolean;
  setIsOpen: (open: boolean) => void;
  revalidate: () => Promise<void>;
  revalidating: boolean;
}

const CartContext = createContext<CartContextType | undefined>(undefined);

function loadInitialItems(): CartItem[] {
  try {
    return deserializeCart(localStorage.getItem(STORAGE_KEY));
  } catch {
    return [];
  }
}

export const CartProvider = ({ children }: { children: ReactNode }) => {
  const [items, setItems] = useState<CartItem[]>(() => loadInitialItems());
  const [isOpen, setIsOpen] = useState(false);
  const [revalidating, setRevalidating] = useState(false);
  const itemsRef = useRef<CartItem[]>(items);
  // Keep itemsRef synchronized during render so child effects (e.g. CartDrawer opening on the same commit
  // as addItem) never read a stale pre-click cart snapshot.
  itemsRef.current = items;

  // Persist on every change. Every localStorage access is wrapped: private browsing, quota limits or a
  // disabled storage API must never crash the app.
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, serializeCart(items));
    } catch {
      // ignore storage errors
    }
  }, [items]);

  const addItem = useCallback((input: AddItemInput, quantity: number = 1) => {
    const productId = input.productId || input.dbProductId;
    if (!productId || !isUuid(productId)) {
      toast.error("This item isn't available for online checkout yet.");
      return;
    }
    setItems((prev) =>
      addLine(
        prev,
        {
          productId,
          variantKey: input.variantKey ?? null,
          name: input.name,
          brand: input.brand,
          image: input.image,
          size: input.size,
          color: input.color,
          price: input.price ?? 0,
        },
        quantity
      )
    );
    playAddToCartSound();
    setIsOpen(true);
  }, []);

  const removeItem = useCallback((lineId: string) => {
    setItems((prev) => removeLine(prev, lineId));
  }, []);

  const updateQuantity = useCallback((lineId: string, quantity: number) => {
    setItems((prev) => updateLineQuantity(prev, lineId, quantity));
  }, []);

  const clearCart = useCallback(() => setItems([]), []);

  const revalidate = useCallback(async () => {
    const currentItems = itemsRef.current;
    if (currentItems.length === 0) return;

    setRevalidating(true);
    try {
      const ids = Array.from(new Set(currentItems.map((i) => i.productId)));
      const { data, error } = await supabase
        .from("db_products")
        .select("id, name, price, is_active, stock_quantity, stock_status, variant_stock, images")
        .in("id", ids);
      if (error) {
        toast.error("Could not verify your cart. Please check your connection and try again.");
        return;
      }
      setItems((prev) => applyRevalidation(prev, (data || []) as RevalidationRow[]));
    } catch {
      toast.error("Could not verify your cart. Please check your connection and try again.");
    } finally {
      setRevalidating(false);
    }
  }, []);

  const totalItems = items.reduce((sum, i) => sum + i.quantity, 0);

  return (
    <CartContext.Provider
      value={{
        items,
        addItem,
        removeItem,
        updateQuantity,
        clearCart,
        totalItems,
        isOpen,
        setIsOpen,
        revalidate,
        revalidating,
      }}
    >
      {children}
    </CartContext.Provider>
  );
};

export const useCart = () => {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error("useCart must be used within CartProvider");
  return ctx;
};

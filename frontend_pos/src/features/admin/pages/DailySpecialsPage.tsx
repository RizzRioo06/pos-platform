import { useEffect, useState } from "react";
import toast from "react-hot-toast";
import { useLanguage } from "../../../contexts/LanguageContext";
import {
  listDailySpecials,
  addItemToDay,
  removeItemFromDay,
  type DailySpecialResponse,
} from "../../../api/dailySpecialApi";
import { listMenu } from "../../../api/menuApi";
import type { MenuItem } from "../../../types/domain";
import { getErrorMessage } from "../../../utils/errors";
import { X, Loader, Plus } from "lucide-react";

interface SpecialDay {
  dayOfWeek: string;
  items: DailySpecialResponse[];
  isLoading?: boolean;
  isSaving?: boolean;
}

const DAYS_OF_WEEK = [
  "MONDAY",
  "TUESDAY",
  "WEDNESDAY",
  "THURSDAY",
  "FRIDAY",
  "SATURDAY",
  "SUNDAY",
];

const DAY_DISPLAY: Record<string, Record<string, string>> = {
  MONDAY: { EN: "Monday", MM: "တနင်္လာ", TH: "จันทร์" },
  TUESDAY: { EN: "Tuesday", MM: "အင်္ဂါ", TH: "อังคาร" },
  WEDNESDAY: { EN: "Wednesday", MM: "ဗုဒ္ဓဟူး", TH: "พุธ" },
  THURSDAY: { EN: "Thursday", MM: "ကြာသပတ်", TH: "พฤหัสบดี" },
  FRIDAY: { EN: "Friday", MM: "သောကြာ", TH: "ศุกร์" },
  SATURDAY: { EN: "Saturday", MM: "စနေ", TH: "เสาร์" },
  SUNDAY: { EN: "Sunday", MM: "တနင်္ဂနွေ", TH: "อาทิตย์" },
};

const DAILY_SPECIAL_CATEGORY_NAMES = new Set([
  "daily special",
  "daily specials",
  "special menu",
  "specials",
]);

const isDailySpecialCategory = (name?: string | null) =>
  DAILY_SPECIAL_CATEGORY_NAMES.has((name ?? "").trim().toLowerCase());

const getLocalizedMenuItemName = (
  item: Pick<MenuItem, "nameEn" | "nameMy" | "nameTh">,
  language: "EN" | "MM" | "TH",
) => {
  if (language === "MM") return item.nameMy || item.nameEn || "";
  if (language === "TH") return item.nameTh || item.nameEn || "";
  return item.nameEn || "";
};

export default function DailySpecialsPage() {
  const { language } = useLanguage();
  const [specials, setSpecials] = useState<SpecialDay[]>([]);
  const [menuItems, setMenuItems] = useState<MenuItem[]>([]);
  const [isLoadingMenuItems, setIsLoadingMenuItems] = useState(true);
  const [selectedItems, setSelectedItems] = useState<Record<string, string>>({});

  // Load menu items and current specials
  useEffect(() => {
    const loadData = async () => {
      try {
        // Load active, available items from the category reserved for daily specials.
        const items = await listMenu();
        const availableMenuItems = items.filter(
          (item) =>
            item.isActive &&
            item.isAvailable &&
            isDailySpecialCategory(item.category?.nameEn)
        );
        setMenuItems(availableMenuItems);

        // Load daily specials
        const dailySpecials = await listDailySpecials();

        // Group by day
        const specjalsByDay = new Map<string, DailySpecialResponse[]>();
        DAYS_OF_WEEK.forEach((day) => {
          specjalsByDay.set(day, []);
        });

        dailySpecials.forEach((special) => {
          const items = specjalsByDay.get(special.dayOfWeek) || [];
          items.push(special);
          specjalsByDay.set(special.dayOfWeek, items);
        });

        // Build specials array
        const daysData: SpecialDay[] = DAYS_OF_WEEK.map((day) => ({
          dayOfWeek: day,
          items: specjalsByDay.get(day) || [],
        }));

        setSpecials(daysData);
      } catch (error) {
        toast.error(getErrorMessage(error, "Failed to load specials"));
      } finally {
        setIsLoadingMenuItems(false);
      }
    };

    loadData();
  }, []);

  const handleAddItem = async (dayOfWeek: string, menuItemId: string) => {
    if (!menuItemId) {
      toast.error("Please select a menu item");
      return;
    }

    const existingForDay = specials.find((day) =>
      day.dayOfWeek === dayOfWeek &&
      day.items.some((item) => item.menuItemId === menuItemId),
    );
    if (existingForDay) {
      toast.error(`This item is already assigned to ${DAY_DISPLAY[dayOfWeek].EN}`);
      return;
    }

    setSpecials((prev) =>
      prev.map((s) =>
        s.dayOfWeek === dayOfWeek ? { ...s, isSaving: true } : s
      )
    );

    try {
      const result = await addItemToDay(dayOfWeek, menuItemId);
      toast.success("Item added to specials");

      setSpecials((prev) =>
        prev.map((s) =>
          s.dayOfWeek === dayOfWeek
            ? { ...s, items: [...s.items, result], isSaving: false }
            : s
        )
      );

      // Reset selection
      setSelectedItems((prev) => {
        const newSelected = { ...prev };
        delete newSelected[dayOfWeek];
        return newSelected;
      });
    } catch (error) {
      toast.error(getErrorMessage(error, "Failed to add item"));
      setSpecials((prev) =>
        prev.map((s) =>
          s.dayOfWeek === dayOfWeek ? { ...s, isSaving: false } : s
        )
      );
    }
  };

  const handleRemoveItem = async (dayOfWeek: string, menuItemId: string) => {
    if (!window.confirm(`Remove this item from ${DAY_DISPLAY[dayOfWeek].EN}?`)) {
      return;
    }

    setSpecials((prev) =>
      prev.map((s) =>
        s.dayOfWeek === dayOfWeek ? { ...s, isSaving: true } : s
      )
    );

    try {
      await removeItemFromDay(dayOfWeek, menuItemId);
      toast.success("Item removed from specials");

      setSpecials((prev) =>
        prev.map((s) =>
          s.dayOfWeek === dayOfWeek
            ? {
                ...s,
                items: s.items.filter((item) => item.menuItemId !== menuItemId),
                isSaving: false,
              }
            : s
        )
      );
    } catch (error) {
      toast.error(getErrorMessage(error, "Failed to remove item"));
      setSpecials((prev) =>
        prev.map((s) =>
          s.dayOfWeek === dayOfWeek ? { ...s, isSaving: false } : s
        )
      );
    }
  };

  if (isLoadingMenuItems) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <Loader className="w-8 h-8 animate-spin text-blue-600" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50 p-6">
      <div className="max-w-4xl mx-auto">
        {/* Header */}
        <div className="mb-8">
          <h1 className="text-3xl font-bold text-gray-900">
            Daily Specials
          </h1>
          <p className="text-gray-600 mt-2">
            Set featured menu items for each day of the week
          </p>
        </div>

        {/* Days Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {specials.map((day) => (
            <div
              key={day.dayOfWeek}
              className="bg-white rounded-lg shadow-sm border border-gray-200 p-6"
            >
              {/* Day Title */}
              <h2 className="text-lg font-semibold text-gray-900 mb-4">
                {DAY_DISPLAY[day.dayOfWeek].EN}
              </h2>

              {/* Current Items Display */}
              {day.items.length > 0 && (
                <div className="mb-4 space-y-2">
                  {day.items.map((item) => (
                    <div
                      key={item.menuItemId}
                      className="flex items-start justify-between p-3 bg-blue-50 border border-blue-200 rounded"
                    >
                      <div className="flex-1">
                        <p className="font-semibold text-gray-900">
                          {item.menuItem
                            ? getLocalizedMenuItemName(item.menuItem, language)
                            : ""}
                        </p>
                        <p className="text-sm text-gray-600">
                          ฿{Number(item.menuItem?.price || 0).toFixed(2)}
                        </p>
                      </div>
                      <button
                        onClick={() =>
                          handleRemoveItem(day.dayOfWeek, item.menuItemId)
                        }
                        disabled={day.isSaving}
                        className="ml-2 p-1 text-red-600 hover:bg-red-100 rounded disabled:text-gray-400"
                        title="Remove"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {/* Add Item Section */}
              <div className="border-t pt-4">
                <label className="block text-sm font-medium text-gray-700 mb-2">
                  Add Item
                </label>

                <div className="flex min-w-0 gap-2">
                  <select
                    value={selectedItems[day.dayOfWeek] || ""}
                    onChange={(e) =>
                      setSelectedItems((prev) => ({
                        ...prev,
                        [day.dayOfWeek]: e.target.value,
                      }))
                    }
                    className="min-w-0 flex-1 px-4 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent outline-none disabled:bg-gray-100"
                    disabled={day.isSaving}
                  >
                    <option value="">
                      Select Item...
                    </option>
                    {menuItems.map((item) => {
                      const isAlreadyAdded = day.items.some((special) => special.menuItemId === item.id);
                      if (isAlreadyAdded) return null;

                      return (
                        <option key={item.id} value={item.id}>
                          {getLocalizedMenuItemName(item, language)}{" "}
                          (฿{Number(item.price).toFixed(2)})
                        </option>
                      );
                    })}
                  </select>

                  <button
                    onClick={() =>
                      handleAddItem(day.dayOfWeek, selectedItems[day.dayOfWeek])
                    }
                    disabled={
                      day.isSaving ||
                      !selectedItems[day.dayOfWeek]
                    }
                    className="shrink-0 px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 disabled:bg-gray-400 disabled:cursor-not-allowed transition flex items-center gap-2"
                  >
                    {day.isSaving ? (
                      <Loader className="w-4 h-4 animate-spin" />
                    ) : (
                      <Plus className="w-4 h-4" />
                    )}
                    <span className="hidden sm:inline">
                      Add
                    </span>
                  </button>
                </div>
              </div>

              {/* Empty State */}
              {day.items.length === 0 && (
                <div className="mt-4 p-3 bg-gray-50 border border-gray-200 rounded text-center">
                  <p className="text-sm text-gray-500">
                    No items set for this day
                  </p>
                </div>
              )}
            </div>
          ))}
        </div>

        {/* Info Box */}
        <div className="mt-8 p-4 bg-blue-50 border border-blue-200 rounded-lg">
          <p className="text-sm text-gray-700">
            Add multiple items as daily specials for each day. Only items from the Daily Special or Special Menu category are available.
          </p>
        </div>
      </div>
    </div>
  );
}

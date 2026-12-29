import { ShopSetupCard } from "../components/ShopSetupCard";
import { DemoCatalogCard } from "../components/DemoCatalogCard";
import { deployment } from "../../../config/runtime";
import { useSearchParams } from "react-router-dom";
import { BrandingCard } from "../components/BrandingCard";
import { useShopBrand } from "../layout/shopBrand";
import { useStaffWorkflow } from "../layout/staffWorkflow";
import { OrderingDefaultsCard } from "../components/OrderingDefaultsCard";
import { Eye, EyeOff, Globe, Lock, Loader, Printer, User, UserPlus } from "lucide-react";
import { useEffect, useState } from "react";
import toast from "react-hot-toast";
import { useAuthStore } from "../../../stores/authStore";
import { useLanguage } from "../../../contexts/LanguageContext";
import { getErrorMessage } from "../../../utils/errors";
import { createWaiter } from "../../../api/authApi";
import type { Order } from "../../../types/domain";
import { printKitchenTicket } from "../../../utils/printOrder";
import { getWebUsbSupportStatus } from "../../../utils/usbPrinter";
import {
  getNativePairedBluetoothPrinters,
  clearSelectedNativeBluetoothPrinter,
  getSelectedNativeBluetoothPrinter,
  isNativeBluetoothPrinterAvailable,
  requestNativeBluetoothPrinterPermissions,
  selectNativeBluetoothPrinter,
  type NativeBluetoothDevice,
} from "../../../utils/nativeBluetoothPrinter";
import {
  findNativeUsbPrinters,
  getSelectedNativeUsbPrinter,
  isNativeUsbPrinterAvailable,
  selectNativeUsbPrinter,
  type NativeUsbDevice,
} from "../../../utils/nativeUsbPrinter";
import {
  DEFAULT_PRINTER_SETTINGS,
  getPrinterConnectionLabel,
  getPrinterSettings,
  savePrinterSettings,
  type PrinterConnectionMode,
  type PrinterSettings,
} from "../../../utils/printerSettings";
import {
  enqueueNativeKitchenReprint,
  getNativeKitchenPrintServiceStatus,
  isNativeKitchenPrintServiceAvailable,
  startNativeKitchenPrintService,
  stopNativeKitchenPrintService,
  saveAndSyncPrinterSettings,
  type NativeKitchenPrintServiceStatus,
} from "../../../utils/nativeKitchenPrintService";

import { KitchenModeCard } from "../../kitchen/KitchenModeCard";
import { KitchenPrintLanguageStatus } from "../components/KitchenPrintLanguageStatus";
import { ShopProfileCard } from "../components/ShopProfileCard";
import { ShowcaseSettingsCard } from "../components/ShowcaseSettingsCard";

const sections = {
  setup: "Shop setup",
  ordering: "Ordering",
  profile: "Shop profile",
  branding: "Branding",
  devices: "Devices & language",
  accounts: "Accounts",
};
export function SettingsPage() {
  const { brand, onSaved } = useShopBrand();
  const workflow = useStaffWorkflow();
  const [params, setParams] = useSearchParams();
  const section = params.get("section") || "ordering";
  const active = Object.hasOwn(sections, section) ? section : "ordering";
  const reviewKitchen = active === "ordering" && params.get("review") === "kitchen";
  const select = (id: string) => setParams({ section: id }, { replace: true });
  const { user, changePassword, updateProfile } = useAuthStore();
  const { language, setLanguage } = useLanguage();
  const [profileForm, setProfileForm] = useState({
    name: "",
    email: "",
    password: "",
  });
  const [passwordForm, setPasswordForm] = useState({
    oldPassword: "",
    newPassword: "",
    confirmPassword: "",
  });
  const [waiterForm, setWaiterForm] = useState({
    name: "",
    email: "",
    password: "",
    confirmPassword: "",
  });
  const [visiblePasswords, setVisiblePasswords] = useState<Record<string, boolean>>({});
  const togglePasswordVisibility = (field: string) => {
    setVisiblePasswords((current) => ({ ...current, [field]: !current[field] }));
  };
  const passwordVisibilityButton = (field: string) => {
    const isVisible = Boolean(visiblePasswords[field]);
    return (
      <button
        type="button"
        className="absolute inset-y-0 right-2 flex items-center text-muted-foreground hover:text-foreground"
        onClick={() => togglePasswordVisibility(field)}
        aria-label={isVisible ? "Hide password" : "Show password"}
        title={isVisible ? "Hide password" : "Show password"}
      >
        {isVisible ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
      </button>
    );
  };
  const shopName = brand?.name ?? "Your shop";
  const [printerForm, setPrinterForm] = useState<PrinterSettings>(DEFAULT_PRINTER_SETTINGS);
  const [nativeBluetoothDevices, setNativeBluetoothDevices] = useState<NativeBluetoothDevice[]>([]);
  const [nativeSelectedPrinter, setNativeSelectedPrinter] = useState<NativeBluetoothDevice | null>(
    null,
  );
  const [nativeUsbDevices, setNativeUsbDevices] = useState<NativeUsbDevice[]>([]);
  const [nativeSelectedUsbPrinter, setNativeSelectedUsbPrinter] = useState<NativeUsbDevice | null>(
    null,
  );
  const [findingBluetoothPrinters, setFindingBluetoothPrinters] = useState(false);
  const [reconnectingBluetoothPrinter, setReconnectingBluetoothPrinter] = useState(false);
  const [findingUsbPrinters, setFindingUsbPrinters] = useState(false);
  const [kitchenPrintStatus, setKitchenPrintStatus] =
    useState<NativeKitchenPrintServiceStatus | null>(null);
  const [updatingKitchenPrintService, setUpdatingKitchenPrintService] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);
  const [creatingWaiter, setCreatingWaiter] = useState(false);
  const [savingPrinterSettings, setSavingPrinterSettings] = useState(false);
  const [testingPrinter, setTestingPrinter] = useState(false);
  const [loadingDevices, setLoadingDevices] = useState(true);
  const hasNativeBluetoothPrinter = isNativeBluetoothPrinterAvailable();
  const hasNativeUsbPrinter = isNativeUsbPrinterAvailable();
  const hasNativeKitchenPrintService = isNativeKitchenPrintServiceAvailable();
  const webUsbSupport = getWebUsbSupportStatus();

  useEffect(() => {
    setProfileForm((prev) => ({
      name: user?.name ?? "",
      email: user?.email ?? "",
      password: prev.password,
    }));
  }, [user?.email, user?.name]);

  useEffect(() => {
    let isMounted = true;

    const initialize = async () => {
      try {
        setPrinterForm(getPrinterSettings());

        const tasks: Promise<unknown>[] = [];

        if (hasNativeBluetoothPrinter) {
          tasks.push(
            getSelectedNativeBluetoothPrinter()
              .then((device) => {
                if (isMounted && device.selected) {
                  setNativeSelectedPrinter(device);
                }
              })
              .catch(() => {
                if (isMounted) {
                  setNativeSelectedPrinter(null);
                }
              }),
          );
        }

        if (hasNativeUsbPrinter) {
          tasks.push(
            getSelectedNativeUsbPrinter()
              .then((device) => {
                if (isMounted && device.selected) {
                  setNativeSelectedUsbPrinter(device);
                }
              })
              .catch(() => {
                if (isMounted) {
                  setNativeSelectedUsbPrinter(null);
                }
              }),
          );
        }

        if (hasNativeKitchenPrintService) {
          tasks.push(
            getNativeKitchenPrintServiceStatus()
              .then((status) => {
                if (isMounted) {
                  setKitchenPrintStatus(status);
                }
              })
              .catch(() => {
                if (isMounted) {
                  setKitchenPrintStatus(null);
                }
              }),
          );
        }

        await Promise.allSettled(tasks);
      } finally {
        if (isMounted) {
          setLoadingDevices(false);
        }
      }
    };

    void initialize();
    return () => {
      isMounted = false;
    };
  }, [hasNativeBluetoothPrinter, hasNativeUsbPrinter, hasNativeKitchenPrintService]);

  const handleFindNativeBluetoothPrinters = async () => {
    setFindingBluetoothPrinters(true);
    try {
      const permission = await requestNativeBluetoothPrinterPermissions();
      if (!permission.granted) {
        toast.error("Bluetooth permission is required to find printers");
        return;
      }

      const devices = await getNativePairedBluetoothPrinters();
      setNativeBluetoothDevices(devices);
      if (devices.length === 0) {
        toast.error("No Bluetooth printers found. Turn on the printer and try again.");
      } else {
        toast.success(`Found ${devices.length} Bluetooth device${devices.length === 1 ? "" : "s"}`);
      }
    } catch (error) {
      toast.error(getErrorMessage(error, "Unable to find Bluetooth printers"));
    } finally {
      setFindingBluetoothPrinters(false);
    }
  };

  const applyNativeBluetoothSelection = async (device: NativeBluetoothDevice) => {
    const selected = await selectNativeBluetoothPrinter(device);
    setNativeSelectedPrinter(selected);
    setPrinterForm((prev) => ({
      ...prev,
      connectionMode: "bluetooth",
      bluetoothDeviceName: selected.name,
    }));
    return selected;
  };

  const handleSelectNativeBluetoothPrinter = async (device: NativeBluetoothDevice) => {
    try {
      const selected = await applyNativeBluetoothSelection(device);
      toast.success(`${selected.name} selected for Bluetooth printing`);
    } catch (error) {
      toast.error(getErrorMessage(error, "Unable to select Bluetooth printer"));
    }
  };

  const handleReconnectNativeBluetoothPrinter = async () => {
    setReconnectingBluetoothPrinter(true);
    try {
      const permission = await requestNativeBluetoothPrinterPermissions();
      if (!permission.granted) {
        toast.error("Bluetooth permission is required to reconnect the printer");
        return;
      }

      const savedPrinter = nativeSelectedPrinter ?? (await getSelectedNativeBluetoothPrinter());
      const hasSavedPrinter =
        "selected" in savedPrinter ? savedPrinter.selected : Boolean(savedPrinter.address);
      if (!hasSavedPrinter || !savedPrinter.address) {
        toast.error("No saved Bluetooth printer to reconnect. Select a printer first.");
        return;
      }

      const devices = await getNativePairedBluetoothPrinters();
      setNativeBluetoothDevices(devices);

      const matchedDevice = devices.find((device) => device.address === savedPrinter.address);
      if (!matchedDevice) {
        toast.error("Saved printer was not found. Turn it on and try again.");
        return;
      }

      const selected = await applyNativeBluetoothSelection(matchedDevice);
      toast.success(`${selected.name} reconnected. Try printing again.`);
    } catch (error) {
      toast.error(getErrorMessage(error, "Unable to reconnect Bluetooth printer"));
    } finally {
      setReconnectingBluetoothPrinter(false);
    }
  };

  const handleForgetNativeBluetoothPrinter = async () => {
    try {
      await clearSelectedNativeBluetoothPrinter();
      setNativeSelectedPrinter(null);
      setNativeBluetoothDevices([]);
      setPrinterForm((prev) => ({
        ...prev,
        bluetoothDeviceName: "",
      }));
      toast.success("Saved Bluetooth printer cleared");
    } catch (error) {
      toast.error(getErrorMessage(error, "Unable to clear saved Bluetooth printer"));
    }
  };

  const handleFindNativeUsbPrinters = async () => {
    setFindingUsbPrinters(true);
    try {
      const devices = await findNativeUsbPrinters();
      setNativeUsbDevices(devices);
      if (devices.length === 0) {
        toast.error("No USB printers found. Connect the printer and try again.");
      } else {
        toast.success(`Found ${devices.length} USB device${devices.length === 1 ? "" : "s"}`);
      }
    } catch (error) {
      toast.error(getErrorMessage(error, "Unable to find USB printers"));
    } finally {
      setFindingUsbPrinters(false);
    }
  };

  const handleSelectNativeUsbPrinter = async (device: NativeUsbDevice) => {
    try {
      const selected = await selectNativeUsbPrinter(device);
      setNativeSelectedUsbPrinter(selected);
      setPrinterForm((prev) => ({
        ...prev,
        connectionMode: "usb",
        usbDeviceName: selected.name,
      }));
      toast.success(`${selected.name} selected for USB printing`);
    } catch (error) {
      toast.error(getErrorMessage(error, "Unable to select USB printer"));
    }
  };

  const handlePrinterSave = async (settings = printerForm) => {
    setSavingPrinterSettings(true);
    const nextSettings: PrinterSettings = {
      ...settings,
      printerName: settings.printerName.trim() || DEFAULT_PRINTER_SETTINGS.printerName,
      ipAddress: settings.ipAddress.trim(),
      port: Number(settings.port) || DEFAULT_PRINTER_SETTINGS.port,
      bluetoothDeviceName: settings.bluetoothDeviceName.trim(),
      usbDeviceName: settings.usbDeviceName.trim(),
      mediumAppName: settings.mediumAppName.trim(),
    };

    if (
      nextSettings.connectionMode === "network_ip" &&
      (!nextSettings.ipAddress || nextSettings.port < 1)
    ) {
      toast.error("Printer IP address and port are required");
      setSavingPrinterSettings(false);
      return false;
    }

    if (nextSettings.connectionMode === "medium_app" && !nextSettings.mediumAppName) {
      toast.error("Medium app name is required");
      setSavingPrinterSettings(false);
      return false;
    }

    setPrinterForm(nextSettings);
    try {
      const status = await saveAndSyncPrinterSettings(nextSettings);
      if (status) setKitchenPrintStatus(status);
      toast.success("Printer settings saved on this device and synchronized where available");
      return true;
    } catch (error) {
      toast.error(getErrorMessage(error, "Unable to synchronize Android printer settings"));
      if (hasNativeKitchenPrintService) {
        setKitchenPrintStatus(await getNativeKitchenPrintServiceStatus().catch(() => null));
      }
      return false;
    } finally {
      setSavingPrinterSettings(false);
    }
  };

  const handlePrinterTest = async () => {
    if (!(await handlePrinterSave())) {
      return;
    }

    const sampleOrder: Order = {
      id: "test-print-order",
      orderNumber: "TEST",
      orderType: "DINE_IN",
      tableName: "Printer Setup",
      createdAt: new Date().toISOString(),
      items: [
        {
          manualPrintToKitchen: true,
          name: "Test Tea",
          nameMy: "လက်ဖက်ရည် စမ်းသပ်ခြင်း",
          quantity: 1,
          customerNote: "Printer settings test",
        },
      ],
    };

    try {
      setTestingPrinter(true);
      if (hasNativeKitchenPrintService) {
        const status = await getNativeKitchenPrintServiceStatus();
        if (status.enabled) {
          await enqueueNativeKitchenReprint(sampleOrder);
          setKitchenPrintStatus(await getNativeKitchenPrintServiceStatus());
          toast.success(`Kitchen test queued (${printerForm.kitchenLanguage})`);
          return;
        }
      }
      await printKitchenTicket(sampleOrder, shopName || "Your shop");
      toast.success("Test print sent");
    } catch (error) {
      toast.error(getErrorMessage(error, "Unable to send test print"));
    } finally {
      setTestingPrinter(false);
    }
  };

  const handleStartKitchenAutoPrint = async () => {
    if (!["bluetooth", "usb", "network_ip"].includes(printerForm.connectionMode)) {
      toast.error("Android background auto-print supports Bluetooth, USB, or Network/IP printers");
      return;
    }

    setUpdatingKitchenPrintService(true);
    try {
      const nextSettings = {
        ...printerForm,
        printerName: printerForm.printerName.trim() || DEFAULT_PRINTER_SETTINGS.printerName,
        ipAddress: printerForm.ipAddress.trim(),
        port: Number(printerForm.port) || DEFAULT_PRINTER_SETTINGS.port,
        bluetoothDeviceName: printerForm.bluetoothDeviceName.trim(),
        usbDeviceName: printerForm.usbDeviceName.trim(),
        mediumAppName: printerForm.mediumAppName.trim(),
      };
      // Startup preserves the native language. A changed selection requires an explicit save.
      const status = await startNativeKitchenPrintService(nextSettings, shopName || "Your shop");
      setKitchenPrintStatus(status);
      savePrinterSettings(nextSettings);
      setPrinterForm(nextSettings);
      toast.success("Android background printing started");
    } catch (error) {
      toast.error(getErrorMessage(error, "Unable to start background printing"));
    } finally {
      setUpdatingKitchenPrintService(false);
    }
  };

  const handleStopKitchenAutoPrint = async () => {
    setUpdatingKitchenPrintService(true);
    try {
      const status = await stopNativeKitchenPrintService();
      setKitchenPrintStatus(status);
      toast.success("Android background printing stopped");
    } catch (error) {
      toast.error(getErrorMessage(error, "Unable to stop background printing"));
    } finally {
      setUpdatingKitchenPrintService(false);
    }
  };

  const handleProfileSave = async () => {
    if (!profileForm.name.trim() || !profileForm.email.trim() || !profileForm.password) {
      toast.error("Fill in all profile fields");
      return;
    }

    setSavingProfile(true);
    try {
      await updateProfile({
        name: profileForm.name.trim(),
        email: profileForm.email.trim(),
        password: profileForm.password,
      });
      setProfileForm((prev) => ({ ...prev, password: "" }));
      toast.success("Admin profile updated");
    } catch (error) {
      toast.error(getErrorMessage(error, "Unable to update admin profile"));
    } finally {
      setSavingProfile(false);
    }
  };

  const handlePasswordChange = async () => {
    if (!passwordForm.oldPassword || !passwordForm.newPassword) {
      toast.error("Fill in all password fields");
      return;
    }
    if (passwordForm.newPassword !== passwordForm.confirmPassword) {
      toast.error("Passwords do not match");
      return;
    }

    setSavingPassword(true);
    try {
      await changePassword({
        oldPassword: passwordForm.oldPassword,
        newPassword: passwordForm.newPassword,
      });
      toast.success("Password updated");
      setPasswordForm({ oldPassword: "", newPassword: "", confirmPassword: "" });
    } catch (error) {
      toast.error(getErrorMessage(error, "Unable to update password"));
    } finally {
      setSavingPassword(false);
    }
  };

  const handleCreateWaiter = async () => {
    if (!waiterForm.name.trim() || !waiterForm.email.trim() || !waiterForm.password) {
      toast.error("Fill in all staff account fields");
      return;
    }
    if (waiterForm.name.trim().length < 2) {
      toast.error("Enter a staff name with at least 2 characters");
      return;
    }
    if (waiterForm.password.length < 6) {
      toast.error("Staff password must be at least 6 characters");
      return;
    }
    if (waiterForm.password !== waiterForm.confirmPassword) {
      toast.error("Staff passwords do not match");
      return;
    }

    setCreatingWaiter(true);
    try {
      const waiter = await createWaiter({
        name: waiterForm.name.trim(),
        email: waiterForm.email.trim(),
        password: waiterForm.password,
      });
      toast.success(`Staff account created for ${waiter.name} with the Waiter role`);
      setWaiterForm({ name: "", email: "", password: "", confirmPassword: "" });
    } catch (error) {
      toast.error(getErrorMessage(error, "Unable to create staff account"));
    } finally {
      setCreatingWaiter(false);
    }
  };

  return (
    <div className="max-w-7xl mx-auto space-y-6 px-4 pb-10 sm:px-6">
      <div className="space-y-2">
        <h2 className="text-2xl font-semibold text-foreground">Settings</h2>
        <p className="max-w-2xl text-sm text-muted-foreground">
          Manage your shop, public website and staff access.
        </p>
      </div>

      <nav
        aria-label="Settings sections"
        className="flex flex-wrap gap-1 rounded-xl border border-border bg-card p-1.5"
      >
        {Object.entries(sections).map(([id, label]) => (
          <button
            key={id}
            type="button"
            aria-current={active === id ? "page" : undefined}
            onClick={() => select(id)}
            className={
              active === id
                ? "rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground"
                : "rounded-lg px-4 py-2.5 text-sm font-medium text-muted-foreground hover:bg-muted"
            }
          >
            {label}
          </button>
        ))}
      </nav>
      {active === "setup" && user?.role === "ADMIN" && <ShopSetupCard />}
      <div hidden={active !== "ordering"} className="space-y-6">
        {reviewKitchen && (
          <KitchenModeCard automaticKitchen={workflow.settings?.automaticKitchen} />
        )}
        <OrderingDefaultsCard onSaved={workflow.onSaved} />
        {!reviewKitchen &&
          (workflow.settings?.automaticKitchen === false ? (
            <details className="rounded-xl border border-border bg-card">
              <summary className="cursor-pointer p-5 font-semibold">
                Food service · Kitchen settings
              </summary>
              <KitchenModeCard automaticKitchen={false} />
            </details>
          ) : (
            <KitchenModeCard />
          ))}
      </div>
      <div hidden={active !== "branding"} className="space-y-6">
        <BrandingCard openProfile={() => select("profile")} />
        {deployment.demoMode && active === "branding" && user?.role === "ADMIN" && (
          <DemoCatalogCard />
        )}
        <ShowcaseSettingsCard />
      </div>
      <div hidden={active !== "profile"}>
        <ShopProfileCard onSaved={onSaved} />
      </div>
      <div hidden={active !== "accounts"}>
        <div className="rounded-xl border border-border bg-card shadow-sm">
          <div className="border-b border-border px-6 py-5">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-full bg-primary/10">
                <UserPlus className="h-5 w-5 text-primary" />
              </div>
              <div>
                <h4>Staff account</h4>
                <p className="text-sm text-muted-foreground">
                  Create a login for the register with the Waiter role.
                </p>
              </div>
            </div>
          </div>
          <div className="space-y-4 p-6">
            <div>
              <label className="text-sm" htmlFor="staff-name">
                Staff name
              </label>
              <input
                id="staff-name"
                type="text"
                value={waiterForm.name}
                onChange={(event) =>
                  setWaiterForm((prev) => ({ ...prev, name: event.target.value }))
                }
                className="mt-1 w-full rounded-lg border border-border bg-input-background px-3 py-2 hover:border-primary/40"
              />
            </div>
            <div>
              <label className="text-sm" htmlFor="staff-email">
                Login email
              </label>
              <input
                id="staff-email"
                type="email"
                value={waiterForm.email}
                onChange={(event) =>
                  setWaiterForm((prev) => ({ ...prev, email: event.target.value }))
                }
                className="mt-1 w-full rounded-lg border border-border bg-input-background px-3 py-2 hover:border-primary/40"
              />
            </div>
            <div className="grid gap-3 md:grid-cols-2">
              <div>
                <label className="text-sm" htmlFor="staff-password">
                  Password
                </label>
                <div className="relative mt-1">
                  <input
                    id="staff-password"
                    type={visiblePasswords.waiterPassword ? "text" : "password"}
                    value={waiterForm.password}
                    onChange={(event) =>
                      setWaiterForm((prev) => ({ ...prev, password: event.target.value }))
                    }
                    className="w-full rounded-lg border border-border bg-input-background px-3 py-2 pr-10 hover:border-primary/40"
                  />
                  {passwordVisibilityButton("waiterPassword")}
                </div>
              </div>
              <div>
                <label className="text-sm" htmlFor="staff-password-confirm">
                  Confirm password
                </label>
                <div className="relative mt-1">
                  <input
                    id="staff-password-confirm"
                    type={visiblePasswords.waiterConfirmPassword ? "text" : "password"}
                    value={waiterForm.confirmPassword}
                    onChange={(event) =>
                      setWaiterForm((prev) => ({ ...prev, confirmPassword: event.target.value }))
                    }
                    className="w-full rounded-lg border border-border bg-input-background px-3 py-2 pr-10 hover:border-primary/40"
                  />
                  {passwordVisibilityButton("waiterConfirmPassword")}
                </div>
              </div>
            </div>
            <div className="rounded-lg bg-muted px-3 py-2 text-sm text-muted-foreground">
              This role can take orders, confirm payments, browse the catalog and access table and
              kitchen tools. Only admins can manage stock, returns, accounts and shop settings.
            </div>
            <button
              type="button"
              onClick={handleCreateWaiter}
              disabled={creatingWaiter}
              className="w-full rounded-lg bg-primary px-4 py-2 text-primary-foreground disabled:opacity-70"
            >
              {creatingWaiter ? "Creating..." : "Create staff account"}
            </button>
          </div>
        </div>
      </div>
      {active === "devices" && loadingDevices && (
        <p
          role="status"
          className="flex items-center gap-3 rounded-xl border border-border bg-card p-5"
        >
          <Loader aria-hidden="true" className="h-5 w-5 animate-spin text-primary" />
          Loading device settings… You can use the other sections while you wait.
        </p>
      )}
      <div
        className={active === "devices" && !loadingDevices ? "grid gap-6 lg:grid-cols-2" : "hidden"}
      >
        <div className="rounded-xl border border-border bg-card shadow-sm">
          <div className="border-b border-border px-6 py-5">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-full bg-primary/10">
                <Printer className="h-5 w-5 text-primary" />
              </div>
              <div>
                <h4>Printer Settings</h4>
                <p className="text-sm text-muted-foreground">
                  Saved per laptop, phone, or POS device
                </p>
              </div>
            </div>
          </div>
          <div className="space-y-4 p-6">
            <div>
              <label className="text-sm">Printer Name</label>
              <input
                type="text"
                value={printerForm.printerName}
                onChange={(event) =>
                  setPrinterForm((prev) => ({ ...prev, printerName: event.target.value }))
                }
                className="mt-1 w-full rounded-lg border border-border bg-input-background px-3 py-2 hover:border-primary/40"
              />
            </div>

            <div className="grid gap-3 md:grid-cols-2">
              <div>
                <label className="text-sm">Connection Method</label>
                <select
                  value={printerForm.connectionMode}
                  onChange={(event) =>
                    setPrinterForm((prev) => ({
                      ...prev,
                      connectionMode: event.target.value as PrinterConnectionMode,
                    }))
                  }
                  className="mt-1 w-full rounded-lg border border-border bg-input-background px-3 py-2 hover:border-primary/40"
                >
                  <option value="browser">{getPrinterConnectionLabel("browser")}</option>
                  <option value="network_ip">{getPrinterConnectionLabel("network_ip")}</option>
                  <option value="bluetooth">{getPrinterConnectionLabel("bluetooth")}</option>
                  <option value="usb">{getPrinterConnectionLabel("usb")}</option>
                  <option value="medium_app">{getPrinterConnectionLabel("medium_app")}</option>
                </select>
              </div>
              <div>
                <label className="text-sm">Paper Size</label>
                <select
                  value={printerForm.paperSize}
                  onChange={(event) =>
                    setPrinterForm((prev) => ({
                      ...prev,
                      paperSize: event.target.value === "58mm" ? "58mm" : "80mm",
                    }))
                  }
                  className="mt-1 w-full rounded-lg border border-border bg-input-background px-3 py-2 hover:border-primary/40"
                >
                  <option value="80mm">80mm</option>
                  <option value="58mm">58mm</option>
                </select>
              </div>
            </div>

            <div>
              <label className="text-sm">Kitchen / Delivery Language</label>
              <select
                value={printerForm.kitchenLanguage}
                onChange={(event) =>
                  setPrinterForm((prev) => ({
                    ...prev,
                    kitchenLanguage: event.target.value === "EN" ? "EN" : "MM",
                  }))
                }
                className="mt-1 w-full rounded-lg border border-border bg-input-background px-3 py-2 hover:border-primary/40"
              >
                <option value="EN">English text</option>
                <option value="MM">Myanmar bitmap</option>
              </select>
            </div>

            {hasNativeKitchenPrintService && printerForm.kitchenLanguage === "MM" && (
              <div>
                <label className="text-sm">Burmese ticket spacing</label>
                <select
                  value={printerForm.myanmarPrintSpacing}
                  onChange={(event) =>
                    setPrinterForm((prev) => ({
                      ...prev,
                      myanmarPrintSpacing: event.target.value === "COMPACT" ? "COMPACT" : "NORMAL",
                    }))
                  }
                  className="mt-1 w-full rounded-lg border border-border bg-input-background px-3 py-2 hover:border-primary/40"
                >
                  <option value="NORMAL">Normal spacing</option>
                  <option value="COMPACT">Compact spacing (test for newer printers)</option>
                </select>
                <p className="mt-1 text-xs text-muted-foreground">
                  Applies to Burmese bitmap tickets on this Android device. Check a long ticket for
                  clipped marks before using it during service.
                </p>
              </div>
            )}

            {printerForm.connectionMode === "network_ip" && (
              <div className="grid gap-3 md:grid-cols-[1fr_120px]">
                <div>
                  <label className="text-sm">Printer IP Address</label>
                  <input
                    type="text"
                    value={printerForm.ipAddress}
                    placeholder="192.168.1.55"
                    onChange={(event) =>
                      setPrinterForm((prev) => ({ ...prev, ipAddress: event.target.value }))
                    }
                    className="mt-1 w-full rounded-lg border border-border bg-input-background px-3 py-2 hover:border-primary/40"
                  />
                </div>
                <div>
                  <label className="text-sm">Port</label>
                  <input
                    type="number"
                    min={1}
                    value={printerForm.port}
                    onChange={(event) =>
                      setPrinterForm((prev) => ({ ...prev, port: Number(event.target.value) }))
                    }
                    className="mt-1 w-full rounded-lg border border-border bg-input-background px-3 py-2 hover:border-primary/40"
                  />
                </div>
              </div>
            )}

            {printerForm.connectionMode === "bluetooth" && (
              <div className="space-y-3">
                {isNativeBluetoothPrinterAvailable() && (
                  <div className="space-y-3 rounded-lg border border-border p-3">
                    <div>
                      <label className="text-sm">Bluetooth print transport</label>
                      <select
                        value={printerForm.bluetoothTransportProfile}
                        onChange={(event) =>
                          setPrinterForm((prev) => ({
                            ...prev,
                            bluetoothTransportProfile: event.target
                              .value as PrinterSettings["bluetoothTransportProfile"],
                          }))
                        }
                        className="mt-1 w-full rounded-lg border border-border bg-input-background px-3 py-2"
                      >
                        <option value="AUTO">Auto (current behavior)</option>
                        <option value="BLE_RELIABLE">Reliable BLE (slower, paced)</option>
                        <option value="SPP">Bluetooth Classic / SPP only</option>
                      </select>
                    </div>
                    <label className="flex items-start gap-2 text-sm">
                      <input
                        type="checkbox"
                        checked={printerForm.retryBluetoothAfterPartialFailure}
                        onChange={(event) =>
                          setPrinterForm((prev) => ({
                            ...prev,
                            retryBluetoothAfterPartialFailure: event.target.checked,
                          }))
                        }
                      />
                      <span>
                        Retry using the next transport after a partial failure (may print a
                        duplicate). This does not apply while SPP-only is selected.
                      </span>
                    </label>
                  </div>
                )}
                <div>
                  <label className="text-sm">Bluetooth Printer Name</label>
                  <input
                    type="text"
                    value={printerForm.bluetoothDeviceName}
                    placeholder="Optional. Leave blank to show all BLE devices"
                    onChange={(event) =>
                      setPrinterForm((prev) => ({
                        ...prev,
                        bluetoothDeviceName: event.target.value,
                      }))
                    }
                    className="mt-1 w-full rounded-lg border border-border bg-input-background px-3 py-2 hover:border-primary/40"
                  />
                </div>

                {hasNativeBluetoothPrinter && (
                  <div className="space-y-3 rounded-lg border border-border p-3">
                    <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                      <div>
                        <p className="text-sm font-medium">Native Android Printer</p>
                        <p className="text-xs text-muted-foreground">
                          {nativeSelectedPrinter
                            ? `Selected: ${nativeSelectedPrinter.name}`
                            : "Turn on the printer, find it, then select it here."}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={handleFindNativeBluetoothPrinters}
                        disabled={findingBluetoothPrinters}
                        className="rounded-lg border border-border px-3 py-2 text-sm hover:bg-muted disabled:opacity-70"
                      >
                        {findingBluetoothPrinters ? "Finding..." : "Find Printer"}
                      </button>
                      <button
                        type="button"
                        onClick={handleReconnectNativeBluetoothPrinter}
                        disabled={reconnectingBluetoothPrinter}
                        className="rounded-lg border border-primary/30 px-3 py-2 text-sm text-primary hover:bg-primary/5 disabled:opacity-70"
                      >
                        {reconnectingBluetoothPrinter ? "Reconnecting..." : "Reconnect Printer"}
                      </button>
                      <button
                        type="button"
                        onClick={handleForgetNativeBluetoothPrinter}
                        className="rounded-lg border border-destructive/30 px-3 py-2 text-sm text-destructive hover:bg-destructive/5"
                      >
                        Forget Printer
                      </button>
                    </div>

                    {nativeBluetoothDevices.length > 0 && (
                      <div className="space-y-2">
                        {nativeBluetoothDevices.map((device) => (
                          <button
                            key={device.address}
                            type="button"
                            onClick={() => handleSelectNativeBluetoothPrinter(device)}
                            className="flex w-full items-center justify-between gap-3 rounded-lg border border-border px-3 py-2 text-left text-sm hover:bg-muted"
                          >
                            <span>
                              <span className="block font-medium">{device.name}</span>
                              <span className="block text-xs text-muted-foreground">
                                {device.address} {device.type ? `- ${device.type}` : ""}
                              </span>
                            </span>
                            <span className="text-xs text-primary">
                              {nativeSelectedPrinter?.address === device.address
                                ? "Selected"
                                : "Select"}
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {printerForm.connectionMode === "usb" && (
              <div className="space-y-3">
                <div>
                  <label className="text-sm">USB Printer Name</label>
                  <input
                    type="text"
                    value={printerForm.usbDeviceName}
                    placeholder="Select a USB printer or leave blank for browser USB picker"
                    onChange={(event) =>
                      setPrinterForm((prev) => ({
                        ...prev,
                        usbDeviceName: event.target.value,
                      }))
                    }
                    className="mt-1 w-full rounded-lg border border-border bg-input-background px-3 py-2 hover:border-primary/40"
                  />
                </div>

                {hasNativeUsbPrinter && (
                  <div className="space-y-3 rounded-lg border border-border p-3">
                    <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                      <div>
                        <p className="text-sm font-medium">Native Android USB Printer</p>
                        <p className="text-xs text-muted-foreground">
                          {nativeSelectedUsbPrinter
                            ? `Selected: ${nativeSelectedUsbPrinter.name}`
                            : "Connect the USB printer, find it, then select it here."}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={handleFindNativeUsbPrinters}
                        disabled={findingUsbPrinters}
                        className="rounded-lg border border-border px-3 py-2 text-sm hover:bg-muted disabled:opacity-70"
                      >
                        {findingUsbPrinters ? "Finding..." : "Find USB Printer"}
                      </button>
                    </div>

                    {nativeUsbDevices.length > 0 && (
                      <div className="space-y-2">
                        {nativeUsbDevices.map((device) => (
                          <button
                            key={device.deviceName}
                            type="button"
                            onClick={() => handleSelectNativeUsbPrinter(device)}
                            className="flex w-full items-center justify-between gap-3 rounded-lg border border-border px-3 py-2 text-left text-sm hover:bg-muted"
                          >
                            <span>
                              <span className="block font-medium">{device.name}</span>
                              <span className="block text-xs text-muted-foreground">
                                VID {device.vendorId} / PID {device.productId}
                              </span>
                            </span>
                            <span className="text-xs text-primary">
                              {nativeSelectedUsbPrinter?.deviceName === device.deviceName
                                ? "Selected"
                                : "Select"}
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {!hasNativeUsbPrinter && (
                  <div className="rounded-lg border border-border p-3 text-sm">
                    <p className="font-medium">Browser USB Status</p>
                    <p className="mt-1 text-xs text-muted-foreground">{webUsbSupport.message}</p>
                  </div>
                )}
              </div>
            )}

            {printerForm.connectionMode === "medium_app" && (
              <div>
                <label className="text-sm">Medium App Name</label>
                <input
                  type="text"
                  value={printerForm.mediumAppName}
                  placeholder="RawBT, Bluetooth Print, or bridge app"
                  onChange={(event) =>
                    setPrinterForm((prev) => ({ ...prev, mediumAppName: event.target.value }))
                  }
                  className="mt-1 w-full rounded-lg border border-border bg-input-background px-3 py-2 hover:border-primary/40"
                />
              </div>
            )}

            <label className="flex items-center gap-3 rounded-lg border border-border px-3 py-2 text-sm">
              <input
                type="checkbox"
                checked={printerForm.autoPrint}
                onChange={(event) =>
                  setPrinterForm((prev) => ({ ...prev, autoPrint: event.target.checked }))
                }
                className="h-4 w-4"
              />
              Auto-open print dialog after ticket loads
            </label>

            <div className="rounded-lg bg-muted px-3 py-2 text-sm text-muted-foreground">
              Bluetooth, USB, and network printers use native Android printing inside the POS app.
              In browsers, network printers need a backend running on the same network as the
              printer. If raw network printing fails in a browser, the app falls back to browser
              print. A hosted Render backend cannot reach a private LAN printer IP like 192.168.x.x.
            </div>

            <div className="space-y-3 rounded-lg border border-border p-3">
              <div>
                <p className="text-sm font-medium">Android background printing</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Keep this running for queued receipts, delivery slips and kitchen tickets, even
                  when the screen is closed. Change automatic kitchen tickets separately in
                  Ordering.
                </p>
              </div>
              {!hasNativeKitchenPrintService && (
                <div className="rounded-lg bg-warning/10 px-3 py-2 text-xs text-warning">
                  This control is available only inside the native Android app.
                </div>
              )}
              <div className="rounded-lg bg-muted px-3 py-2 text-xs text-muted-foreground">
                Status:{" "}
                {!hasNativeKitchenPrintService
                  ? "Unavailable on this device"
                  : !kitchenPrintStatus
                    ? "Unknown. Check the Android print service before starting it."
                    : kitchenPrintStatus.running
                      ? "Running"
                      : kitchenPrintStatus.enabled
                        ? "Enabled but not running"
                        : "Stopped"}
                {kitchenPrintStatus?.lastError
                  ? ` - Last error: ${kitchenPrintStatus.lastError}`
                  : ""}
                {kitchenPrintStatus?.jobs
                  ? ` - Queue: ${kitchenPrintStatus.jobs.filter((job) => job.status === "pending" || job.status === "printing").length} pending, ${kitchenPrintStatus.jobs.filter((job) => job.status === "failed").length} failed`
                  : ""}
              </div>
              {hasNativeKitchenPrintService && printerForm.connectionMode === "bluetooth" && (
                <p className="text-xs text-muted-foreground">
                  Android saved Bluetooth transport:{" "}
                  {kitchenPrintStatus?.bluetoothTransportProfile ?? "Unknown — save settings"}
                  {kitchenPrintStatus?.bluetoothTransportProfile === "SPP"
                    ? " · SPP-only (BLE fallback disabled)"
                    : kitchenPrintStatus?.retryBluetoothAfterPartialFailure
                      ? " · partial-failure retry enabled (duplicates possible)"
                      : " · partial-failure retry disabled"}
                </p>
              )}
              {hasNativeKitchenPrintService && (
                <KitchenPrintLanguageStatus
                  selectedLanguage={printerForm.kitchenLanguage}
                  status={kitchenPrintStatus}
                />
              )}
              <div className="grid gap-3 md:grid-cols-2">
                <button
                  type="button"
                  onClick={handleStartKitchenAutoPrint}
                  disabled={
                    !hasNativeKitchenPrintService ||
                    updatingKitchenPrintService ||
                    savingPrinterSettings
                  }
                  className="rounded-lg bg-primary px-4 py-2 text-primary-foreground disabled:opacity-70"
                >
                  {updatingKitchenPrintService ? "Updating..." : "Start Background Print"}
                </button>
                <button
                  type="button"
                  onClick={handleStopKitchenAutoPrint}
                  disabled={
                    !hasNativeKitchenPrintService ||
                    updatingKitchenPrintService ||
                    !kitchenPrintStatus?.enabled
                  }
                  className="rounded-lg border border-border px-4 py-2 hover:bg-muted disabled:opacity-60"
                >
                  Stop Background Print
                </button>
              </div>
            </div>

            <div className="grid gap-3 md:grid-cols-2">
              <button
                type="button"
                onClick={() => void handlePrinterSave()}
                disabled={savingPrinterSettings || testingPrinter}
                className="rounded-lg bg-primary px-4 py-2 text-primary-foreground disabled:opacity-70"
              >
                {savingPrinterSettings ? "Saving printer..." : "Save Printer Settings"}
              </button>
              <button
                type="button"
                onClick={handlePrinterTest}
                disabled={testingPrinter || savingPrinterSettings}
                className="rounded-lg border border-border px-4 py-2 hover:bg-muted disabled:opacity-70"
              >
                {testingPrinter ? "Testing printer..." : "Test Print"}
              </button>
            </div>
          </div>
        </div>

        <div className="rounded-xl border border-border bg-card shadow-sm">
          <div className="border-b border-border px-6 py-5">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-full bg-secondary/30">
                <Globe className="h-5 w-5 text-secondary" />
              </div>
              <div>
                <h4>Language Settings</h4>
                <p className="text-sm text-muted-foreground">Preferred display language</p>
              </div>
            </div>
          </div>
          <div className="space-y-4 p-6">
            <div>
              <label className="text-sm">System Language</label>
              <select
                value={language}
                onChange={(event) => setLanguage(event.target.value as "EN" | "TH" | "MM")}
                className="mt-1 w-full rounded-lg border border-border bg-input-background px-3 py-2 hover:border-primary/40"
              >
                <option value="EN">English</option>
                <option value="TH">ภาษาไทย (Thai)</option>
                <option value="MM">မြန်မာဘာသာ (Burmese)</option>
              </select>
            </div>
            <div>
              <label className="text-sm">Receipt Language</label>
              <select
                value={printerForm.receiptLanguage}
                onChange={(event) => {
                  const receiptLanguage: "EN" | "MM" = event.target.value === "MM" ? "MM" : "EN";
                  const nextSettings = { ...printerForm, receiptLanguage };
                  setPrinterForm(nextSettings);
                  void handlePrinterSave(nextSettings);
                }}
                className="mt-1 w-full rounded-lg border border-border bg-input-background px-3 py-2"
              >
                <option value="EN">English</option>
                <option value="MM">Burmese</option>
              </select>
            </div>
          </div>
        </div>
      </div>

      <div className={active === "accounts" ? "grid gap-6 lg:grid-cols-2" : "hidden"}>
        <div className="rounded-xl border border-border bg-card shadow-sm">
          <div className="border-b border-border px-6 py-5">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-full bg-accent/20">
                <User className="h-5 w-5 text-accent" />
              </div>
              <div>
                <h4>Admin Profile</h4>
                <p className="text-sm text-muted-foreground">Change the admin login email</p>
              </div>
            </div>
          </div>
          <div className="space-y-4 p-6">
            <div>
              <label className="text-sm">Name</label>
              <input
                type="text"
                value={profileForm.name}
                onChange={(event) =>
                  setProfileForm((prev) => ({ ...prev, name: event.target.value }))
                }
                className="mt-1 w-full rounded-lg border border-border bg-input-background px-3 py-2 hover:border-primary/40"
              />
            </div>
            <div>
              <label className="text-sm">Email</label>
              <input
                type="email"
                value={profileForm.email}
                onChange={(event) =>
                  setProfileForm((prev) => ({ ...prev, email: event.target.value }))
                }
                className="mt-1 w-full rounded-lg border border-border bg-input-background px-3 py-2 hover:border-primary/40"
              />
            </div>
            <div>
              <label className="text-sm">Current Password</label>
              <div className="relative mt-1">
                <input
                  type={visiblePasswords.profilePassword ? "text" : "password"}
                  value={profileForm.password}
                  onChange={(event) =>
                    setProfileForm((prev) => ({ ...prev, password: event.target.value }))
                  }
                  className="w-full rounded-lg border border-border bg-input-background px-3 py-2 pr-10 hover:border-primary/40"
                />
                {passwordVisibilityButton("profilePassword")}
              </div>
            </div>
            <button
              type="button"
              onClick={handleProfileSave}
              disabled={savingProfile}
              className="w-full rounded-lg bg-primary px-4 py-2 text-primary-foreground disabled:opacity-70"
            >
              {savingProfile ? "Saving..." : "Save Admin Profile"}
            </button>
          </div>
        </div>

        <div className="rounded-xl border border-border bg-card shadow-sm">
          <div className="border-b border-border px-6 py-5">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-full bg-warning/20">
                <Lock className="h-5 w-5 text-warning" />
              </div>
              <div>
                <h4>Change Password</h4>
                <p className="text-sm text-muted-foreground">Secure your admin account</p>
              </div>
            </div>
          </div>
          <div className="space-y-4 p-6">
            <div>
              <label className="text-sm">Current Password</label>
              <div className="relative mt-1">
                <input
                  type={visiblePasswords.oldPassword ? "text" : "password"}
                  value={passwordForm.oldPassword}
                  onChange={(event) =>
                    setPasswordForm((prev) => ({
                      ...prev,
                      oldPassword: event.target.value,
                    }))
                  }
                  className="w-full rounded-lg border border-border bg-input-background px-3 py-2 pr-10 hover:border-primary/40"
                />
                {passwordVisibilityButton("oldPassword")}
              </div>
            </div>
            <div>
              <label className="text-sm">New Password</label>
              <div className="relative mt-1">
                <input
                  type={visiblePasswords.newPassword ? "text" : "password"}
                  value={passwordForm.newPassword}
                  onChange={(event) =>
                    setPasswordForm((prev) => ({
                      ...prev,
                      newPassword: event.target.value,
                    }))
                  }
                  className="w-full rounded-lg border border-border bg-input-background px-3 py-2 pr-10 hover:border-primary/40"
                />
                {passwordVisibilityButton("newPassword")}
              </div>
            </div>
            <div>
              <label className="text-sm">Confirm Password</label>
              <div className="relative mt-1">
                <input
                  type={visiblePasswords.confirmPassword ? "text" : "password"}
                  value={passwordForm.confirmPassword}
                  onChange={(event) =>
                    setPasswordForm((prev) => ({
                      ...prev,
                      confirmPassword: event.target.value,
                    }))
                  }
                  className="w-full rounded-lg border border-border bg-input-background px-3 py-2 pr-10 hover:border-primary/40"
                />
                {passwordVisibilityButton("confirmPassword")}
              </div>
            </div>
            <button
              type="button"
              onClick={handlePasswordChange}
              disabled={savingPassword}
              className="w-full rounded-lg bg-primary px-4 py-2 text-primary-foreground"
            >
              {savingPassword ? "Updating..." : "Update Password"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

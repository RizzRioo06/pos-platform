import { Eye, EyeOff, Globe, Lock, Loader, Printer, Store, User, UserPlus } from "lucide-react";
import { useEffect, useState } from "react";
import toast from "react-hot-toast";
import { useAuthStore } from "../../../stores/authStore";
import { useLanguage } from "../../../contexts/LanguageContext";
import { getErrorMessage } from "../../../utils/errors";
import { createWaiter } from "../../../api/authApi";
import { getShopSettings, updateShopSettings } from "../../../api/settingsApi";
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

import { KitchenPrintLanguageStatus } from "../components/KitchenPrintLanguageStatus";
import { ShowcaseSettingsCard } from "../components/ShowcaseSettingsCard";

export function SettingsPage() {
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
  const [shopForm, setShopForm] = useState({
    name: "Ahnyar House",
    address: "",
    phone: "",
    taxId: "",
    wifiSsid: "",
    wifiPassword: "",
    mapLink: "",
    facebookLink: "",
  });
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
  const [savingShop, setSavingShop] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);
  const [creatingWaiter, setCreatingWaiter] = useState(false);
  const [savingPrinterSettings, setSavingPrinterSettings] = useState(false);
  const [testingPrinter, setTestingPrinter] = useState(false);
  const [loadingPage, setLoadingPage] = useState(true);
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

        tasks.push(
          getShopSettings()
            .then((settings) => {
              if (isMounted) {
                setShopForm({
                  name: settings.name,
                  address: settings.address ?? "",
                  phone: settings.phone ?? "",
                  taxId: settings.taxId ?? "",
                  wifiSsid: settings.wifiSsid ?? "",
                  wifiPassword: settings.wifiPassword ?? "",
                  mapLink: settings.mapLink ?? "",
                  facebookLink: settings.facebookLink ?? "",
                });
              }
            })
            .catch((error) => {
              if (isMounted) {
                toast.error(getErrorMessage(error, "Unable to load shop settings"));
              }
            }),
        );

        await Promise.allSettled(tasks);
      } finally {
        if (isMounted) {
          setLoadingPage(false);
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
      await printKitchenTicket(sampleOrder, shopForm.name || "Ahnyar House");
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
      const status = await startNativeKitchenPrintService(
        nextSettings,
        shopForm.name || "Ahnyar House",
      );
      setKitchenPrintStatus(status);
      savePrinterSettings(nextSettings);
      setPrinterForm(nextSettings);
      toast.success("Android kitchen auto-print started");
    } catch (error) {
      toast.error(getErrorMessage(error, "Unable to start kitchen auto-print"));
    } finally {
      setUpdatingKitchenPrintService(false);
    }
  };

  const handleStopKitchenAutoPrint = async () => {
    setUpdatingKitchenPrintService(true);
    try {
      const status = await stopNativeKitchenPrintService();
      setKitchenPrintStatus(status);
      toast.success("Android kitchen auto-print stopped");
    } catch (error) {
      toast.error(getErrorMessage(error, "Unable to stop kitchen auto-print"));
    } finally {
      setUpdatingKitchenPrintService(false);
    }
  };

  const handleShopSave = async () => {
    if (!shopForm.name.trim()) {
      toast.error("Shop name is required");
      return;
    }

    setSavingShop(true);
    try {
      const settings = await updateShopSettings({
        name: shopForm.name.trim(),
        address: shopForm.address.trim() || null,
        phone: shopForm.phone.trim() || null,
        taxId: shopForm.taxId.trim() || null,
        wifiSsid: shopForm.wifiSsid.trim() || null,
        wifiPassword: shopForm.wifiPassword.trim() || null,
        mapLink: shopForm.mapLink.trim() || null,
        facebookLink: shopForm.facebookLink.trim() || null,
      });
      setShopForm({
        name: settings.name,
        address: settings.address ?? "",
        phone: settings.phone ?? "",
        taxId: settings.taxId ?? "",
        wifiSsid: settings.wifiSsid ?? "",
        wifiPassword: settings.wifiPassword ?? "",
        mapLink: settings.mapLink ?? "",
        facebookLink: settings.facebookLink ?? "",
      });
      toast.success("Shop settings saved");
    } catch (error) {
      toast.error(getErrorMessage(error, "Unable to save shop settings"));
    } finally {
      setSavingShop(false);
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
      toast.error("Fill in all waiter account fields");
      return;
    }
    if (waiterForm.password.length < 6) {
      toast.error("Waiter password must be at least 6 characters");
      return;
    }
    if (waiterForm.password !== waiterForm.confirmPassword) {
      toast.error("Waiter passwords do not match");
      return;
    }

    setCreatingWaiter(true);
    try {
      const waiter = await createWaiter({
        name: waiterForm.name.trim(),
        email: waiterForm.email.trim(),
        password: waiterForm.password,
      });
      toast.success(`Waiter account created for ${waiter.name}`);
      setWaiterForm({ name: "", email: "", password: "", confirmPassword: "" });
    } catch (error) {
      toast.error(getErrorMessage(error, "Unable to create waiter account"));
    } finally {
      setCreatingWaiter(false);
    }
  };

  if (loadingPage) {
    return (
      <div className="max-w-7xl mx-auto px-4 pb-10 sm:px-6">
        <div className="rounded-xl border border-border bg-card p-10 text-center shadow-sm">
          <Loader className="mx-auto mb-4 h-10 w-10 animate-spin text-primary" />
          <h2 className="text-xl font-semibold text-foreground">Loading settings...</h2>
          <p className="mt-2 text-sm text-muted-foreground">
            Please wait while printer and device settings are loaded.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto space-y-6 px-4 pb-10 sm:px-6">
      <div className="space-y-2">
        <h2 className="text-2xl font-semibold text-foreground">Settings</h2>
        <p className="max-w-2xl text-sm text-muted-foreground">
          Configure your shop preferences and security settings for your POS.
        </p>
      </div>

      <ShowcaseSettingsCard />

      <div className="grid gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-border bg-card shadow-sm">
          <div className="border-b border-border px-6 py-5">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-full bg-primary/10">
                <UserPlus className="h-5 w-5 text-primary" />
              </div>
              <div>
                <h4>Waiter Account</h4>
                <p className="text-sm text-muted-foreground">Create staff login for order taking</p>
              </div>
            </div>
          </div>
          <div className="space-y-4 p-6">
            <div>
              <label className="text-sm">Waiter Name</label>
              <input
                type="text"
                value={waiterForm.name}
                onChange={(event) =>
                  setWaiterForm((prev) => ({ ...prev, name: event.target.value }))
                }
                className="mt-1 w-full rounded-lg border border-border bg-input-background px-3 py-2 hover:border-primary/40"
              />
            </div>
            <div>
              <label className="text-sm">Login Email</label>
              <input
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
                <label className="text-sm">Password</label>
                <div className="relative mt-1">
                  <input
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
                <label className="text-sm">Confirm Password</label>
                <div className="relative mt-1">
                  <input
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
              Waiters can access orders, tables, menu, categories, and customizations. Admin-only
              pages stay hidden.
            </div>
            <button
              type="button"
              onClick={handleCreateWaiter}
              disabled={creatingWaiter}
              className="w-full rounded-lg bg-primary px-4 py-2 text-primary-foreground disabled:opacity-70"
            >
              {creatingWaiter ? "Creating..." : "Create Waiter Account"}
            </button>
          </div>
        </div>

        <div className="rounded-xl border border-border bg-card shadow-sm">
          <div className="border-b border-border px-6 py-5">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-full bg-primary/10">
                <Store className="h-5 w-5 text-primary" />
              </div>
              <div>
                <h4>Shop Profile</h4>
                <p className="text-sm text-muted-foreground">Basic shop information</p>
              </div>
            </div>
          </div>
          <div className="space-y-4 p-6">
            <div>
              <label className="text-sm">Shop Name</label>
              <input
                type="text"
                value={shopForm.name}
                onChange={(event) => setShopForm((prev) => ({ ...prev, name: event.target.value }))}
                className="mt-1 w-full rounded-lg border border-border bg-input-background px-3 py-2 hover:border-primary/40"
              />
            </div>
            <div>
              <label className="text-sm">Address</label>
              <input
                type="text"
                value={shopForm.address}
                onChange={(event) =>
                  setShopForm((prev) => ({ ...prev, address: event.target.value }))
                }
                className="mt-1 w-full rounded-lg border border-border bg-input-background px-3 py-2 hover:border-primary/40"
              />
            </div>
            <div className="grid gap-3 md:grid-cols-2">
              <div>
                <label className="text-sm">Phone</label>
                <input
                  type="text"
                  value={shopForm.phone}
                  onChange={(event) =>
                    setShopForm((prev) => ({ ...prev, phone: event.target.value }))
                  }
                  className="mt-1 w-full rounded-lg border border-border bg-input-background px-3 py-2 hover:border-primary/40"
                />
              </div>
              <div>
                <label className="text-sm">Tax ID</label>
                <input
                  type="text"
                  value={shopForm.taxId}
                  onChange={(event) =>
                    setShopForm((prev) => ({ ...prev, taxId: event.target.value }))
                  }
                  className="mt-1 w-full rounded-lg border border-border bg-input-background px-3 py-2 hover:border-primary/40"
                />
              </div>
            </div>
            <div className="grid gap-3 md:grid-cols-2">
              <div>
                <label className="text-sm">Map Link</label>
                <input
                  type="url"
                  value={shopForm.mapLink}
                  onChange={(event) =>
                    setShopForm((prev) => ({ ...prev, mapLink: event.target.value }))
                  }
                  className="mt-1 w-full rounded-lg border border-border bg-input-background px-3 py-2 hover:border-primary/40"
                  placeholder="https://maps.google.com/..."
                />
              </div>
              <div>
                <label className="text-sm">Facebook Link</label>
                <input
                  type="url"
                  value={shopForm.facebookLink}
                  onChange={(event) =>
                    setShopForm((prev) => ({ ...prev, facebookLink: event.target.value }))
                  }
                  className="mt-1 w-full rounded-lg border border-border bg-input-background px-3 py-2 hover:border-primary/40"
                  placeholder="https://facebook.com/..."
                />
              </div>
            </div>
            <div className="grid gap-3 md:grid-cols-2">
              <div>
                <label className="text-sm">Wi-Fi SSID</label>
                <input
                  type="text"
                  value={shopForm.wifiSsid}
                  onChange={(event) =>
                    setShopForm((prev) => ({ ...prev, wifiSsid: event.target.value }))
                  }
                  className="mt-1 w-full rounded-lg border border-border bg-input-background px-3 py-2 hover:border-primary/40"
                  placeholder="AhNyar House WiFi"
                />
              </div>
              <div>
                <label className="text-sm">Wi-Fi Password</label>
                <input
                  type="text"
                  value={shopForm.wifiPassword}
                  onChange={(event) =>
                    setShopForm((prev) => ({ ...prev, wifiPassword: event.target.value }))
                  }
                  className="mt-1 w-full rounded-lg border border-border bg-input-background px-3 py-2 hover:border-primary/40"
                  placeholder="Enter Wi-Fi password"
                />
              </div>
            </div>

            <button
              type="button"
              onClick={handleShopSave}
              disabled={savingShop}
              className="w-full rounded-lg bg-primary px-4 py-2 text-primary-foreground disabled:opacity-70"
            >
              {savingShop ? "Saving..." : "Save Changes"}
            </button>
          </div>
        </div>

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
                  Applies to Burmese bitmap tickets on this Android device. Check a long ticket for clipped marks before using it during service.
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
                            bluetoothTransportProfile: event.target.value as PrinterSettings["bluetoothTransportProfile"],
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
                        Retry using the next transport after a partial failure (may print a duplicate).
                        This does not apply while SPP-only is selected.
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
                <p className="text-sm font-medium">Android Background Kitchen Auto-print</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Runs a foreground service that checks for new unpaid open orders and prints
                  kitchen tickets even when the app screen is closed.
                </p>
              </div>
              {!hasNativeKitchenPrintService && (
                <div className="rounded-lg bg-warning/10 px-3 py-2 text-xs text-warning">
                  This control is available only inside the native Android app.
                </div>
              )}
              <div className="rounded-lg bg-muted px-3 py-2 text-xs text-muted-foreground">
                Status:{" "}
                {kitchenPrintStatus?.running
                  ? "Running"
                  : kitchenPrintStatus?.enabled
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
                  Android saved Bluetooth transport: {kitchenPrintStatus?.bluetoothTransportProfile ?? "Unknown — save settings"}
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

      <div className="grid gap-6 lg:grid-cols-2">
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

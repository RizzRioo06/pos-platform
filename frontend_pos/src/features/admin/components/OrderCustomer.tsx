import { useEffect, useState } from "react";
import {
  assignCustomer,
  getOrderCustomer,
  type CustomerLink,
  type CustomerProfile,
} from "../../../api/customerProfileApi";
import { Button } from "../../../shared/ui/Button";
import { getErrorMessage } from "../../../utils/errors";
import { CustomerPicker } from "./CustomerDirectory";

function EditLink({ orderId }: { orderId: string }) {
  const [link, setLink] = useState<CustomerLink | null>();
  const [selected, setSelected] = useState<CustomerProfile | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let active = true;
    getOrderCustomer(orderId)
      .then((data) => {
        if (active) {
          setLink(data);
          setSelected(data?.customer ?? null);
        }
      })
      .catch((err) => {
        if (active) setError(getErrorMessage(err));
      });
    return () => {
      active = false;
    };
  }, [orderId, revision]);
  async function save() {
    if (link === undefined || busy) return;
    setBusy(true);
    setError("");
    try {
      const saved = await assignCustomer(orderId, link?.id ?? null, selected);
      setLink(saved);
      setSelected(saved?.customer ?? null);
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }
  if (error)
    return (
      <div role="alert">
        {error}{" "}
        <Button
          size="sm"
          variant="outline"
          onClick={() => {
            setError("");
            setLink(undefined);
            setRevision((v) => v + 1);
          }}
        >
          Refresh link
        </Button>
      </div>
    );
  if (link === undefined) return <p role="status">Checking customer…</p>;
  const changed = link?.customer.id !== selected?.id;
  return (
    <fieldset disabled={busy} className="mt-2 space-y-2">
      <CustomerPicker value={selected} onChange={setSelected} />
      {changed ? (
        <div className="flex flex-wrap gap-2">
          <Button busy={busy} size="sm" onClick={save}>
            {selected ? "Save link" : "Confirm unlink"}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setSelected(link?.customer ?? null)}>
            Cancel
          </Button>
        </div>
      ) : (
        link && (
          <p className="text-muted-foreground" role="status">
            Linked to this order only.
          </p>
        )
      )}
    </fieldset>
  );
}

export function OrderCustomer({ orderId }: { orderId: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="mt-2 text-sm">
      <button
        type="button"
        aria-expanded={open}
        className="py-2 font-medium text-primary"
        onClick={() => setOpen(!open)}
      >
        {open ? "Hide customer profile" : "Customer profile"}
      </button>
      {open && <EditLink orderId={orderId} />}
    </div>
  );
}

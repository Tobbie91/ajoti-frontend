import { useState } from "react";
import { Alert, Button, Modal, MultiSelect, Stack, Text, TextInput } from "@mantine/core";
import { sendSlotOffer } from "@/utils/api";

export function SlotOfferModal({ circleId, capacity, maxPerCustomer, occupied, onClose, onSent }: {
  circleId: string;
  capacity: number;
  maxPerCustomer: number;
  occupied: number[];
  onClose: () => void;
  onSent: () => void;
}) {
  const [email, setEmail] = useState("");
  const [positions, setPositions] = useState<string[]>([]);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send() {
    if (sending || !email.trim() || positions.length === 0) return;
    const offeredPositions = positions.map(Number).sort((a, b) => a - b);
    if (offeredPositions.some((position, i) => i > 0 && offeredPositions[i - 1] === position - 1)) {
      setError("Leave at least one position between this customer's payouts.");
      return;
    }
    setError(null);
    setSending(true);
    try {
      await sendSlotOffer(circleId, { email: email.trim().toLowerCase(), offeredPositions });
      onSent();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to send the slot offer.");
    } finally {
      setSending(false);
    }
  }

  return (
    <Modal opened onClose={onClose} title="Offer slots to a customer" centered
      closeOnEscape={!sending} closeOnClickOutside={!sending} withCloseButton={!sending}>
      <Stack>
        <Text size="sm" c="dimmed">
          Each selected position is one slot. The customer confirms the offer and collateral before the slots are created.
          Positions remain available until the offer is accepted.
        </Text>
        <TextInput type="email" label="Customer’s Ajoti email" value={email}
          onChange={(event) => setEmail(event.currentTarget.value)} disabled={sending} />
        <MultiSelect label="Offered payout positions" placeholder="Select positions" value={positions}
          onChange={setPositions} maxValues={maxPerCustomer} disabled={sending}
          data={Array.from({ length: capacity }, (_, index) => ({
            value: String(index + 1),
            label: `Position ${index + 1}`,
            disabled: occupied.includes(index + 1),
          }))} />
        {error && <Alert color="red" role="alert">{error}</Alert>}
        <Button color="teal" onClick={send} loading={sending} disabled={!email.trim() || positions.length === 0}>Send slot offer</Button>
      </Stack>
    </Modal>
  );
}

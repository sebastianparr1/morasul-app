import { useEnLinea } from '../lib/useEnLinea'

export default function Estado() {
  const enLinea = useEnLinea()
  return (
    <div className="flex items-center gap-1.5 rounded-full bg-white px-3 py-2 text-[13px] font-extrabold">
      <span className={`h-2 w-2 rounded-full ${enLinea ? 'bg-[#2E9D5B]' : 'bg-[#E0A02B]'}`} />
      {enLinea ? 'En línea' : 'Sin señal'}
    </div>
  )
}

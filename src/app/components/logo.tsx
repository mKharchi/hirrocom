import { useRouter } from "next/navigation";

export function Logo({ className = "brand-mark" }: { className?: string }) {
  const router = useRouter();
    function redirect() {
        router.push("/");
        router.refresh();
      }
    


  return (
    <button className={` ${className}`} onClick={redirect}>
      H
    </button>
  );
}

"use client";

import { useState, useEffect, useRef } from "react";
import { BrowserMultiFormatReader, NotFoundException } from "@zxing/library";
import { Alert, AlertTitle, AlertDescription } from "@/components/ui/alert";
import { VideoOff } from "lucide-react";

type BarcodeScannerProps = {
  onScan: (barcode: string) => void;
};

export default function BarcodeScanner({ onScan }: BarcodeScannerProps) {
  const [hasCameraPermission, setHasCameraPermission] = useState<boolean | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const readerRef = useRef<BrowserMultiFormatReader | null>(null);

  useEffect(() => {
    readerRef.current = new BrowserMultiFormatReader();
    let stream: MediaStream | null = null;

    const startScanner = async () => {
      if (!videoRef.current || !readerRef.current) return;

      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
        setHasCameraPermission(true);
        videoRef.current.srcObject = stream;
        
        await videoRef.current.play();

        readerRef.current.decodeFromVideoDevice(null, videoRef.current, (result, error) => {
          if (result) {
            onScan(result.getText());
          }
          if (error && !(error instanceof NotFoundException)) {
            console.error('Erreur de scan:', error);
          }
        }).catch(err => {
            if (err.name !== 'NotAllowedError' && err.name !== 'NotFoundError') {
                console.error("Erreur de décodage:", err)
            }
        });

      } catch (error) {
        console.error("Erreur d'accès à la caméra:", error);
        setHasCameraPermission(false);
      }
    };

    startScanner();

    // Cleanup function robust to release camera and scanner
    return () => {
      if (readerRef.current) {
        readerRef.current.reset();
        readerRef.current = null;
      }
      if (stream) {
        stream.getTracks().forEach(track => track.stop());
      }
      if (videoRef.current && videoRef.current.srcObject) {
        videoRef.current.srcObject = null;
      }
    };
  // The dependencies are intentionally limited to avoid re-triggering the effect on every state change.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="flex flex-col items-center justify-center space-y-4 p-4">
      <div className="w-full h-64 bg-black rounded-lg flex items-center justify-center relative overflow-hidden">
        <video ref={videoRef} className="w-full h-full object-cover" autoPlay muted playsInline />
        <div className="absolute inset-0 flex flex-col items-center justify-center text-white bg-black bg-opacity-50 pointer-events-none">
          {hasCameraPermission === false ? (
            <>
              <VideoOff className="h-16 w-16" />
              <p>Caméra non disponible</p>
            </>
          ) : (
             <div className="absolute top-1/2 left-0 w-full h-0.5 bg-red-500 animate-[scan_1.5s_ease-in-out_infinite]"></div>
          )}
        </div>
         <style jsx>{`
            @keyframes scan {
                0% { transform: translateY(-50px); }
                50% { transform: translateY(50px); }
                100% { transform: translateY(-50px); }
            }
         `}</style>
      </div>

      {hasCameraPermission === false && (
         <Alert variant="destructive">
            <AlertTitle>Accès à la caméra requis</AlertTitle>
            <AlertDescription>
                Veuillez autoriser l'accès à la caméra pour utiliser cette fonctionnalité.
            </AlertDescription>
        </Alert>
      )}
      <p className="text-sm text-muted-foreground">Pointez la caméra vers un code-barres.</p>
    </div>
  );
}

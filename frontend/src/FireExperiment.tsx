import { useEffect, useRef } from "react";
import * as THREE from "three";


function FireExperiment(){
    const canvasRef = useRef<HTMLCanvasElement>(null);

    useEffect(() => {
        if (!canvasRef.current) return;

        const renderer = new THREE.WebGLRenderer({
            canvas: canvasRef.current,
            antialias: true,
        });

        renderer.setSize(600, 300);
        renderer.setClearColor(0x111111);



        const camera = new THREE.OrthographicCamera(
                -1, 1,
                0.5, -0.5,
                0.1, 10
        );

        camera.position.z = 1;

        const geometry = new THREE.PlaneGeometry(1.5, 0.75);

        const material = new THREE.ShaderMaterial({
            uniforms: {
                uGreenScale: { value: 0.5 },
            },
            vertexShader: `
                varying vec2 vUv;

                void main() {
                vUv = uv;

                gl_Position = projectionMatrix
                            * modelViewMatrix
                            * vec4(position, 1.0);
                }
            `,

            fragmentShader: `
                varying vec2 vUv;
                uniform float uGreenScale;

                void main() {
                gl_FragColor = vec4(1.0, vUv.y * uGreenScale, 0.0, 1.0);
                }
            `,
        });

        const mesh = new THREE.Mesh(geometry, material);

        const scene = new THREE.Scene();
        scene.add(mesh)
        renderer.render(scene, camera);

        return () => {
            geometry.dispose();
            material.dispose();
            renderer.dispose();
        };
    }, []);


    return <canvas ref={canvasRef} />;
}

export default FireExperiment;
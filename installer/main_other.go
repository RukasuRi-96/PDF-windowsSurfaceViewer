//go:build !windows

package main

import (
	"fmt"
	"os"
)

func main() {
	fmt.Fprintln(os.Stderr, "Eagles PDF viewer setup runs on Windows.")
	os.Exit(1)
}

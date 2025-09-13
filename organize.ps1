# Create directories if they don't exist
New-Item -ItemType Directory -Force -Path "even"
New-Item -ItemType Directory -Force -Path "uneven"

# Get all .txt files in the current directory
Get-ChildItem -Filter "*.txt" | ForEach-Object {
    # Extract the number from the filename
    $number = [int]($_.BaseName)
    
    # Check if the number is even or odd
    if ($number % 2 -eq 0) {
        # Move even numbered files to even folder
        Move-Item $_.FullName -Destination "even"
    } else {
        # Move odd numbered files to uneven folder
        Move-Item $_.FullName -Destination "uneven"
    }
} 